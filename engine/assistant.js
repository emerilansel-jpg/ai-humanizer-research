// Floating in-app AI assistant for Humanizer Studio.
// Chat with the server-side agent, confirm pending actions, and submit bug
// reports or feature requests directly from the bottom-right widget.
(function () {
  if (window.__humanizerAssistantLoaded) return;
  window.__humanizerAssistantLoaded = true;

  var STYLE_ID = 'humanizer-assistant-style';
  var MAX_TEXT = 4000;
  var INPUT_MAX_HEIGHT = 112;
  var API_BASE = (window.location.pathname.indexOf('/humanizer') === 0) ? '/api/humanizer' : '/api';

  var ICONS = {
    close: ['M18 6 6 18M6 6l12 12'],
    reset: ['M3 12a9 9 0 1 0 3-6.7M3 4v5h5'],
    send: ['M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z'],
    check: ['m20 6-11 11-5-5'],
    alert: ['M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z'],
    bug: ['M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M6 12H3m18 0h-3M6 18l-2 2m14-2 2 2M8 10h8v5a4 4 0 0 1-8 0v-5ZM6 8h12v4M12 9v8'],
    spark: ['M12 3v4m0 10v4M3 12h4m10 0h4M6.3 6.3l2.5 2.5m6.4 6.4 2.5 2.5m0-11.4-2.5 2.5m-6.4 6.4-2.5 2.5']
  };

  var SUGGESTIONS = [
    'How do I scan and humanize my text?',
    'What does each detector check?',
    'Check my reports'
  ];

  var COMPOSE_TITLES = {
    bug: { title: 'Report a bug', sub: 'Tell us what broke and what you expected to happen.' },
    feature: { title: 'Request a feature', sub: 'Describe the feature you want to see in the studio.' }
  };

  function el(tag, props) {
    var node = document.createElement(tag);
    var attrs = props || {};
    Object.keys(attrs).forEach(function (key) {
      var value = attrs[key];
      if (value === null || value === undefined || value === false) return;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'html') node.innerHTML = value;
      else if (key === 'hidden') node.hidden = Boolean(value);
      else if (key.indexOf('on') === 0 && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
      else if (value === true) node.setAttribute(key, '');
      else node.setAttribute(key, String(value));
    });
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined || child === false) continue;
      if (Array.isArray(child)) {
        child.forEach(function (c) { if (c !== null && c !== undefined && c !== false) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
      } else {
        node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
      }
    }
    return node;
  }

  function svg(paths, size) {
    var NS = 'http://www.w3.org/2000/svg';
    var node = document.createElementNS(NS, 'svg');
    node.setAttribute('viewBox', '0 0 24 24');
    node.setAttribute('width', String(size || 24));
    node.setAttribute('height', String(size || 24));
    node.setAttribute('fill', 'none');
    node.setAttribute('stroke', 'currentColor');
    node.setAttribute('stroke-width', '2');
    node.setAttribute('stroke-linecap', 'round');
    node.setAttribute('stroke-linejoin', 'round');
    node.setAttribute('aria-hidden', 'true');
    paths.forEach(function (d) {
      var p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      node.appendChild(p);
    });
    return node;
  }

  function prettyArgs(args) {
    try { return JSON.stringify(args === undefined ? {} : args, null, 2); }
    catch (e) { return '{}'; }
  }

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.ha-root { --ha-surface: var(--surface, #111a2e); --ha-sunken: var(--bg, #0b1120); --ha-border: var(--border, #243044); --ha-border-strong: var(--border-strong, #33425a); --ha-text: var(--text, #e6edf8); --ha-muted: var(--muted, #94a3b8); --ha-primary: var(--primary, #60a5fa); --ha-primary-soft: var(--primary-soft, rgba(59, 130, 246, 0.16)); --ha-on-primary: var(--on-primary, #0b1120); --ha-green: var(--green, #34d399); --ha-green-soft: var(--green-bg, rgba(16, 185, 129, 0.14)); --ha-red: var(--red, #f87171); --ha-red-soft: var(--red-bg, rgba(239, 68, 68, 0.13)); --ha-amber: var(--amber, #fbbf24); --ha-amber-soft: var(--amber-bg, rgba(245, 158, 11, 0.12)); font-family: inherit; }',
      '.ha-root [hidden] { display: none !important; }',
      '.ha-root .ha-fab { position: fixed; right: 18px; bottom: 18px; z-index: 2000; width: 58px; height: 58px; padding: 0; border: 0; border-radius: 999px; background: linear-gradient(135deg, #3b82f6 0%, #2563eb 55%, #1e3a8a 100%); color: #fff; display: flex; align-items: center; justify-content: center; box-shadow: 0 10px 26px rgba(29, 78, 216, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.28); cursor: pointer; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }',
      '.ha-root .ha-fab:hover { transform: translateY(-1px); }',
      '.ha-root .ha-fab:active { transform: scale(0.96); }',
      '.ha-root .ha-fab:focus-visible { outline: 3px solid var(--ha-primary-soft); outline-offset: 2px; }',
      '.ha-root .ha-fab svg { display: block; }',
      '.ha-root .ha-fab::after { content: ""; position: absolute; top: 2px; right: 2px; width: 12px; height: 12px; border-radius: 999px; background: #34d399; border: 2px solid var(--ha-surface); }',
      '.ha-root .ha-panel { position: fixed; left: 0; right: 0; bottom: 0; z-index: 2001; display: flex; flex-direction: column; width: 100%; height: min(86dvh, 720px); background: var(--ha-surface); color: var(--ha-text); border-top: 1px solid var(--ha-border); border-radius: 20px 20px 0 0; box-shadow: 0 -12px 40px rgba(2, 6, 23, 0.45); overflow: hidden; }',
      '.ha-root .ha-head { flex: 0 0 auto; display: flex; align-items: center; gap: 4px; padding: 12px 8px 12px 16px; border-bottom: 1px solid var(--ha-border); }',
      '.ha-root .ha-head-text { flex: 1 1 auto; min-width: 0; }',
      '.ha-root .ha-title { margin: 0; font-size: 16px; line-height: 1.25; font-weight: 700; color: var(--ha-text); }',
      '.ha-root .ha-sub { margin: 0; font-size: 12.5px; line-height: 1.35; color: var(--ha-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.ha-root .ha-iconbtn { flex: 0 0 auto; width: 42px; height: 42px; padding: 0; border: 0; border-radius: 999px; background: transparent; color: var(--ha-muted); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }',
      '.ha-root .ha-iconbtn:hover { color: var(--ha-text); background: var(--ha-sunken); }',
      '.ha-root .ha-iconbtn:disabled { opacity: 0.4; cursor: not-allowed; }',
      '.ha-root .ha-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }',
      '.ha-root .ha-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 14px 14px 10px; display: flex; flex-direction: column; gap: 10px; background: var(--ha-sunken); }',
      '.ha-root .ha-row { display: flex; width: 100%; }',
      '.ha-root .ha-row-user { justify-content: flex-end; }',
      '.ha-root .ha-row-assistant { justify-content: flex-start; }',
      '.ha-root .ha-msg { display: flex; flex-direction: column; align-items: flex-start; gap: 5px; max-width: 88%; min-width: 0; }',
      '.ha-root .ha-row-user .ha-msg { align-items: flex-end; }',
      '.ha-root .ha-bubble { padding: 10px 13px; border-radius: 16px; font-size: 14.5px; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; }',
      '.ha-root .ha-row-user .ha-bubble { background: var(--ha-primary); color: var(--ha-on-primary); border-bottom-right-radius: 4px; font-weight: 600; }',
      '.ha-root .ha-row-assistant .ha-bubble { background: var(--ha-surface); border: 1px solid var(--ha-border); color: var(--ha-text); border-bottom-left-radius: 4px; }',
      '.ha-root .ha-row-error .ha-bubble { background: var(--ha-red-soft); border-color: var(--ha-red); color: var(--ha-red); }',
      '.ha-root .ha-chip { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; padding: 3px 9px; border-radius: 999px; background: var(--ha-green-soft); color: var(--ha-green); font-size: 12px; font-weight: 700; line-height: 1.4; overflow-wrap: anywhere; }',
      '.ha-root .ha-chip-fail { background: var(--ha-red-soft); color: var(--ha-red); }',
      '.ha-root .ha-typing { display: inline-flex; align-items: center; gap: 5px; padding: 12px 14px; border-radius: 16px; border-bottom-left-radius: 4px; background: var(--ha-surface); border: 1px solid var(--ha-border); }',
      '.ha-root .ha-typing span { width: 7px; height: 7px; border-radius: 999px; background: var(--ha-muted); animation: ha-dot 1s infinite ease-in-out; }',
      '.ha-root .ha-typing span:nth-child(2) { animation-delay: 0.15s; }',
      '.ha-root .ha-typing span:nth-child(3) { animation-delay: 0.3s; }',
      '@keyframes ha-dot { 0%, 80%, 100% { opacity: 0.3; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }',
      '.ha-root .ha-empty { padding: 10px 2px 4px; display: flex; flex-direction: column; gap: 12px; }',
      '.ha-root .ha-empty-text { margin: 0; font-size: 14.5px; line-height: 1.5; color: var(--ha-text); }',
      '.ha-root .ha-suggest { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }',
      '.ha-root .ha-suggest-chip { display: inline-flex; align-items: center; min-height: 40px; max-width: 100%; padding: 7px 13px; border: 1px solid var(--ha-border-strong); border-radius: 14px; background: var(--ha-surface); color: var(--ha-text); font: inherit; font-size: 14px; font-weight: 600; line-height: 1.3; text-align: left; white-space: normal; overflow-wrap: anywhere; cursor: pointer; }',
      '.ha-root .ha-suggest-chip:hover { border-color: var(--ha-primary); color: var(--ha-primary); }',
      '.ha-root .ha-suggest-chip:disabled { opacity: 0.5; cursor: not-allowed; }',
      '.ha-root .ha-notice { margin: 8px 0; padding: 14px; border-radius: 14px; background: var(--ha-amber-soft); border: 1px solid rgba(245, 158, 11, 0.35); color: var(--ha-amber); display: flex; flex-direction: column; gap: 4px; }',
      '.ha-root .ha-notice-title { margin: 0; font-size: 14.5px; font-weight: 700; }',
      '.ha-root .ha-notice-sub { margin: 0; font-size: 13px; line-height: 1.45; }',
      '.ha-root .ha-pending { padding: 12px 14px; border: 2px solid var(--ha-primary); border-radius: 14px; background: var(--ha-surface); display: flex; flex-direction: column; gap: 8px; }',
      '.ha-root .ha-pending-title { margin: 0; font-size: 12px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; color: var(--ha-primary); }',
      '.ha-root .ha-pending-summary { margin: 0; font-size: 14.5px; line-height: 1.45; color: var(--ha-text); overflow-wrap: anywhere; }',
      '.ha-root .ha-pending-details { font-size: 13px; color: var(--ha-muted); }',
      '.ha-root .ha-pending-details summary { cursor: pointer; font-weight: 600; color: var(--ha-primary); }',
      '.ha-root .ha-pending-details pre { margin: 6px 0 0; padding: 10px; border-radius: 10px; background: var(--ha-sunken); border: 1px solid var(--ha-border); font-size: 12px; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 150px; overflow-y: auto; }',
      '.ha-root .ha-pending-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }',
      '.ha-root .ha-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 42px; padding: 0 12px; border-radius: 12px; font: inherit; font-size: 14.5px; font-weight: 700; cursor: pointer; }',
      '.ha-root .ha-btn:disabled { opacity: 0.55; cursor: not-allowed; }',
      '.ha-root .ha-btn-primary { border: 1px solid var(--ha-primary); background: var(--ha-primary); color: var(--ha-on-primary); }',
      '.ha-root .ha-btn-quiet { border: 1px solid var(--ha-border-strong); background: transparent; color: var(--ha-text); }',
      '.ha-root .ha-actions { flex: 0 0 auto; display: flex; gap: 8px; padding: 8px 12px 0; background: var(--ha-surface); border-top: 1px solid var(--ha-border); }',
      '.ha-root .ha-action { flex: 1 1 0; display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 40px; padding: 0 10px; border: 1px solid var(--ha-border-strong); border-radius: 12px; background: var(--ha-surface); color: var(--ha-text); font: inherit; font-size: 13.5px; font-weight: 700; line-height: 1.2; white-space: nowrap; cursor: pointer; }',
      '.ha-root .ha-action:hover { border-color: var(--ha-primary); color: var(--ha-primary); }',
      '.ha-root .ha-action:disabled { opacity: 0.45; cursor: not-allowed; }',
      '.ha-root .ha-compose { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 10px; background: var(--ha-sunken); }',
      '.ha-root .ha-compose-head { display: flex; flex-direction: column; gap: 2px; }',
      '.ha-root .ha-compose-title { margin: 0; font-size: 16px; font-weight: 700; color: var(--ha-text); }',
      '.ha-root .ha-compose-sub { margin: 0; font-size: 13px; line-height: 1.4; color: var(--ha-muted); }',
      '.ha-root .ha-field { display: flex; flex-direction: column; gap: 5px; }',
      '.ha-root .ha-label { font-size: 13px; font-weight: 600; color: var(--ha-muted); }',
      '.ha-root .ha-textarea, .ha-root .ha-input { width: 100%; padding: 10px 12px; border: 1px solid var(--ha-border-strong); border-radius: 12px; background: var(--ha-surface); color: var(--ha-text); font: inherit; font-size: 15px; line-height: 1.45; outline: none; }',
      '.ha-root .ha-textarea { min-height: 130px; resize: vertical; }',
      '.ha-root .ha-textarea:focus, .ha-root .ha-input:focus { border-color: var(--ha-primary); box-shadow: 0 0 0 3px var(--ha-primary-soft); }',
      '.ha-root .ha-hint { margin: 0; font-size: 12px; line-height: 1.45; color: var(--ha-muted); }',
      '.ha-root .ha-error { margin: 0; font-size: 13px; line-height: 1.4; color: var(--ha-red); }',
      '.ha-root .ha-error:empty { display: none; }',
      '.ha-root .ha-compose-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 2px; }',
      '.ha-root .ha-foot { flex: 0 0 auto; display: flex; align-items: flex-end; gap: 8px; padding: 8px 12px max(10px, env(safe-area-inset-bottom, 0px)); border-top: 1px solid var(--ha-border); background: var(--ha-surface); }',
      '.ha-root .ha-input { flex: 1 1 auto; min-width: 0; min-height: 44px; max-height: 112px; padding: 10px 14px; border-radius: 22px; font-size: 15px; resize: none; overflow-y: hidden; }',
      '.ha-root .ha-input:disabled { background: var(--ha-sunken); color: var(--ha-muted); cursor: not-allowed; }',
      '.ha-root .ha-send { flex: 0 0 auto; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 999px; background: var(--ha-primary); color: var(--ha-on-primary); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }',
      '.ha-root .ha-send:disabled { background: var(--ha-sunken); color: var(--ha-muted); border: 1px solid var(--ha-border); cursor: not-allowed; }',
      '.ha-root .ha-toast { position: fixed; left: 50%; bottom: 96px; transform: translateX(-50%); z-index: 2100; max-width: 90vw; padding: 10px 14px; border-radius: 12px; background: #0f172a; color: #f8fafc; border: 1px solid rgba(148, 163, 184, 0.35); font-size: 13px; line-height: 1.4; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3); }',
      '.ha-root .ha-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }',
      '@media (min-width: 1024px) { .ha-root .ha-fab { right: 24px; bottom: 24px; } .ha-root .ha-panel { left: auto; right: 24px; bottom: 92px; width: 390px; height: min(600px, calc(100dvh - 124px)); border: 1px solid var(--ha-border); border-radius: 20px; } }',
      '@media (max-width: 359px) { .ha-root .ha-pending-actions { grid-template-columns: 1fr; } }'
    ].join('\n');
    document.head.appendChild(style);
  }

  function mount() {
    if (document.querySelector('.ha-root')) return;
    injectStyle();

    var state = {
      open: false,
      enabled: true,
      loaded: false,
      loading: false,
      confirming: false,
      sessionId: null,
      messages: [],
      pending: null,
      pendingButtons: null,
      lastActionResult: null,
      composeType: null,
      composing: false
    };
    var sendCounter = 0;

    function request(path, opts) {
      opts = opts || {};
      var method = opts.method || 'GET';
      var body = opts.body;
      var init = { method: method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
      if (body !== undefined && body !== null) {
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      return fetch(API_BASE + '/' + path.replace(/^\/+/, ''), init).then(function (res) {
        return res.text().catch(function () { return ''; }).then(function (text) {
          var payload = null;
          if (text) { try { payload = JSON.parse(text); } catch (e) { payload = null; } }
          if (res.status === 401) {
            var authErr = new Error('Your session expired. Please log in again.');
            authErr.status = 401;
            throw authErr;
          }
          if (!res.ok || (payload && payload.ok === false)) {
            var err = new Error((payload && payload.error) || ('Request failed (' + res.status + ')'));
            err.status = res.status;
            throw err;
          }
          return payload || { ok: true };
        });
      }, function () {
        var netErr = new Error('Network error. Please check your connection.');
        netErr.status = 0;
        throw netErr;
      });
    }

    var root = el('div', { class: 'ha-root' });
    document.body.appendChild(root);

    var toastTimer = null;
    function toast(message) {
      var node = el('div', { class: 'ha-toast', role: 'status', text: message });
      root.appendChild(node);
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { node.remove(); }, 3200);
    }

    var fab = el('button', {
      class: 'ha-fab', type: 'button', 'aria-label': 'Open AI assistant', 'aria-haspopup': 'dialog', 'aria-expanded': 'false',
      title: 'AI assistant', onclick: function () { toggle(); }
    }, svg(ICONS.spark, 26));

    var resetBtn = el('button', {
      class: 'ha-iconbtn', type: 'button', 'aria-label': 'Start a new conversation', title: 'New conversation',
      onclick: function () { resetConversation(); }
    }, svg(ICONS.reset, 20));
    var closeBtn = el('button', {
      class: 'ha-iconbtn', type: 'button', 'aria-label': 'Close AI assistant', title: 'Close',
      onclick: function () { close(); }
    }, svg(ICONS.close, 20));

    var head = el('div', { class: 'ha-head' },
      el('div', { class: 'ha-head-text' },
        el('p', { class: 'ha-title', id: 'ha-title', text: 'Studio Assistant' }),
        el('p', { class: 'ha-sub', text: 'Ask questions, report a bug, or request a feature' })
      ),
      resetBtn, closeBtn
    );

    var list = el('div', { class: 'ha-list', role: 'log', 'aria-live': 'polite', 'aria-relevant': 'additions text', 'aria-label': 'Conversation' });

    var composeTitle = el('p', { class: 'ha-compose-title', text: 'Report a bug' });
    var composeSub = el('p', { class: 'ha-compose-sub', text: '' });
    var descInput = el('textarea', {
      class: 'ha-textarea', rows: '4', maxlength: '4000',
      placeholder: 'Describe what happened, the steps to reproduce, and what you expected. For a feature, describe how it would help you.',
      'aria-label': 'Report details'
    });
    var formError = el('p', { class: 'ha-error', role: 'alert' });
    var composeCancelBtn = el('button', { class: 'ha-btn ha-btn-quiet', type: 'button', onclick: function () { closeCompose(); } }, 'Cancel');
    var composeSubmitBtn = el('button', { class: 'ha-btn ha-btn-primary', type: 'button', onclick: function () { submitCompose(); } }, 'Send');
    var composeSheet = el('div', { class: 'ha-compose', hidden: true, role: 'group', 'aria-label': 'Report form' },
      el('div', { class: 'ha-compose-head' }, composeTitle, composeSub),
      el('label', { class: 'ha-field' }, el('span', { class: 'ha-label', text: 'Message' }), descInput),
      el('p', { class: 'ha-hint', text: 'We receive your message with your account email so we can follow up.' }),
      formError,
      el('div', { class: 'ha-compose-actions' }, composeSubmitBtn, composeCancelBtn)
    );

    var input = el('textarea', {
      class: 'ha-input', rows: '1', maxlength: String(MAX_TEXT), placeholder: 'Write a message.',
      'aria-label': 'Write a message for the AI assistant', enterkeyhint: 'send', autocomplete: 'off'
    });
    var sendBtn = el('button', { class: 'ha-send', type: 'button', 'aria-label': 'Send message', title: 'Send', onclick: function () { submit(); } }, svg(ICONS.send, 20));

    var bugBtn = el('button', { class: 'ha-action', type: 'button', onclick: function () { openCompose('bug'); } },
      svg(ICONS.bug, 16), el('span', { text: 'Report a bug' }));
    var featureBtn = el('button', { class: 'ha-action', type: 'button', onclick: function () { openCompose('feature'); } },
      svg(ICONS.spark, 16), el('span', { text: 'Request a feature' }));
    var actionsRow = el('div', { class: 'ha-actions' }, bugBtn, featureBtn);

    var panel = el('section', { class: 'ha-panel', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'ha-title', hidden: true },
      head,
      el('div', { class: 'ha-body' }, list, composeSheet),
      actionsRow,
      el('div', { class: 'ha-foot' }, input, sendBtn)
    );

    root.append(fab, panel);

    function updateControls() {
      var hasText = input.value.trim().length > 0;
      var busy = state.loading || state.confirming || state.composing;
      input.disabled = !state.enabled || state.composing;
      input.placeholder = state.enabled ? 'Write a message.' : 'AI chat is offline right now';
      sendBtn.disabled = !state.enabled || busy || !hasText;
      resetBtn.disabled = !state.enabled || busy;
      bugBtn.disabled = busy;
      featureBtn.disabled = busy;
      composeSubmitBtn.disabled = state.composing;
      composeCancelBtn.disabled = state.composing;
      composeSubmitBtn.textContent = state.composing ? 'Sending...' : 'Send';
      descInput.disabled = state.composing;
    }

    function autoGrow() {
      input.style.height = 'auto';
      var next = Math.min(input.scrollHeight || 44, INPUT_MAX_HEIGHT);
      input.style.height = Math.max(44, next) + 'px';
      input.style.overflowY = input.scrollHeight > INPUT_MAX_HEIGHT ? 'auto' : 'hidden';
    }

    input.addEventListener('input', function () { autoGrow(); updateControls(); });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        submit();
      }
    });

    function scrollToBottom() {
      try {
        requestAnimationFrame(function () { list.scrollTop = list.scrollHeight; });
      } catch (e) { list.scrollTop = list.scrollHeight; }
    }

    function openCompose(type) {
      if (state.loading || state.confirming || state.composing) return;
      var meta = COMPOSE_TITLES[type] || COMPOSE_TITLES.bug;
      state.composeType = type === 'feature' ? 'feature' : 'bug';
      composeTitle.textContent = meta.title;
      composeSub.textContent = meta.sub;
      descInput.value = '';
      formError.textContent = '';
      list.hidden = true;
      composeSheet.hidden = false;
      updateControls();
      setTimeout(function () {
        if (state.composeType) { try { descInput.focus({ preventScroll: true }); } catch (e) { descInput.focus(); } }
      }, 40);
    }

    function closeCompose() {
      if (state.composing) return;
      state.composeType = null;
      composeSheet.hidden = true;
      list.hidden = false;
      formError.textContent = '';
      updateControls();
      scrollToBottom();
    }

    function deriveTitle(type, description) {
      var firstLine = String(description || '').split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean)[0] || '';
      var title = firstLine.slice(0, 100);
      if (title.length < 3) title = type === 'feature' ? 'Feature request' : 'Bug report';
      return title;
    }

    function submitCompose() {
      if (state.composing) return;
      formError.textContent = '';
      var type = state.composeType === 'feature' ? 'feature' : 'bug';
      var description = descInput.value.trim();
      if (description.length < 10) {
        formError.textContent = 'Please add at least 10 characters so we can understand the request.';
        descInput.focus();
        return;
      }
      if (description.length > 4000) {
        formError.textContent = 'Please keep the message under 4000 characters.';
        descInput.focus();
        return;
      }
      state.composing = true;
      updateControls();
      var title = deriveTitle(type, description);
      request('reports', { method: 'POST', body: { type: type, title: title, description: description } }).then(function (res) {
        state.composing = false;
        state.composeType = null;
        composeSheet.hidden = true;
        list.hidden = false;
        descInput.value = '';
        formError.textContent = '';
        var label = type === 'feature' ? 'Feature request' : 'Bug report';
        var id = res && res.id ? ' (ID ' + res.id + ')' : '';
        appendLocalAssistant(label + ' submitted' + id + '. We will follow up by email if we need more details.', { ticket: true });
        toast(label + ' sent.');
        updateControls();
        if (!state.sessionId) syncSessionId();
      }).catch(function (err) {
        state.composing = false;
        updateControls();
        formError.textContent = (err && err.message) || 'Could not send the report. Please try again.';
      });
    }

    function isTicketConfirmation(msg) {
      if (!msg) return false;
      return msg.ticket === true;
    }

    function messageRow(msg) {
      var kind = msg.role === 'user' ? 'user' : 'assistant';
      var bubble = el('div', { class: 'ha-bubble', text: msg.content || '' });
      var stack = el('div', { class: 'ha-msg' }, bubble);
      if (kind !== 'user' && msg.action_summary && String(msg.content || '').indexOf(String(msg.action_summary)) === -1) {
        stack.appendChild(el('span', { class: 'ha-chip' }, svg(ICONS.check, 13), el('span', { text: String(msg.action_summary) })));
      }
      return el('div', { class: 'ha-row ha-row-' + kind }, stack);
    }

    function typingRow() {
      return el('div', { class: 'ha-row ha-row-assistant', role: 'status' },
        el('span', { class: 'ha-sr-only', text: 'Assistant is typing.' }),
        el('div', { class: 'ha-typing', 'aria-hidden': 'true' }, el('span', {}), el('span', {}), el('span', {}))
      );
    }

    function disabledNotice() {
      return el('div', { class: 'ha-notice', role: 'status' },
        el('p', { class: 'ha-notice-title', text: 'AI chat is offline right now.' }),
        el('p', { class: 'ha-notice-sub', text: 'You can still use Report a bug or Request a feature below and we will receive it.' })
      );
    }

    function emptyState() {
      var chips = el('div', { class: 'ha-suggest' });
      SUGGESTIONS.forEach(function (label) {
        chips.appendChild(el('button', {
          class: 'ha-suggest-chip', type: 'button', disabled: !state.enabled,
          onclick: function () {
            if (!state.enabled || state.loading || state.confirming || state.composing) return;
            input.value = label;
            autoGrow();
            submit();
          }
        }, el('span', { text: label })));
      });
      return el('div', { class: 'ha-empty' },
        el('p', { class: 'ha-empty-text', text: 'Hi! I can explain how the studio works, check your reports, or help you send a bug report or feature request.' }),
        chips
      );
    }

    function pendingCard(pending) {
      var yes = el('button', { class: 'ha-btn ha-btn-primary', type: 'button', onclick: function () { decide(true); } }, 'Confirm');
      var no = el('button', { class: 'ha-btn ha-btn-quiet', type: 'button', onclick: function () { decide(false); } }, 'Cancel');
      state.pendingButtons = { yes: yes, no: no };
      return el('div', { class: 'ha-pending', role: 'group', 'aria-label': 'Needs confirmation' },
        el('p', { class: 'ha-pending-title', text: 'Needs your confirmation' }),
        el('p', { class: 'ha-pending-summary', text: pending.summary || 'Confirm this action to continue.' }),
        el('details', { class: 'ha-pending-details' },
          el('summary', { text: 'View details' }),
          el('pre', { text: (pending.tool || 'action') + '\n' + prettyArgs(pending.args) })
        ),
        el('div', { class: 'ha-pending-actions' }, yes, no)
      );
    }

    function renderList() {
      list.replaceChildren();
      state.pendingButtons = null;

      if (!state.enabled) {
        list.appendChild(disabledNotice());
      }

      if (!state.messages.length) {
        if (state.enabled) list.appendChild(emptyState());
      } else {
        state.messages.forEach(function (msg) { list.appendChild(messageRow(msg)); });
      }

      var ar = state.lastActionResult;
      if (ar && ar.summary) {
        var summary = String(ar.summary);
        var last = state.messages[state.messages.length - 1];
        var already = last && last.role === 'assistant' && String(last.content || '').indexOf(summary) !== -1;
        if (!already) {
          list.appendChild(el('div', { class: 'ha-row ha-row-assistant' },
            el('div', { class: 'ha-msg' },
              el('span', { class: 'ha-chip' + (ar.ok ? '' : ' ha-chip-fail') },
                svg(ar.ok ? ICONS.check : ICONS.alert, 13),
                el('span', { text: summary })
              )
            )
          ));
        }
      }

      if (state.pending) list.appendChild(pendingCard(state.pending));
      updateControls();
      scrollToBottom();
    }

    function appendErrorBubble(message) {
      list.appendChild(el('div', { class: 'ha-row ha-row-assistant ha-row-error', role: 'alert' },
        el('div', { class: 'ha-msg' }, el('div', { class: 'ha-bubble', text: message }))
      ));
      scrollToBottom();
    }

    function appendLocalAssistant(content, extra) {
      state.messages = state.messages.concat([{
        id: 'local-' + Date.now(),
        role: 'assistant',
        content: content,
        created_at: new Date().toISOString()
      }]);
      if (extra && extra.ticket) state.messages[state.messages.length - 1].ticket = true;
      renderList();
      scrollToBottom();
    }

    function loadHistory() {
      var before = sendCounter;
      state.loading = true;
      list.replaceChildren(typingRow());
      updateControls();
      request('chat/session').then(function (data) {
        if (sendCounter !== before) return;
        state.loading = false;
        state.enabled = !(data && data.enabled === false);
        state.sessionId = data && data.session && data.session.id ? data.session.id : null;
        state.messages = Array.isArray(data && data.messages) ? data.messages : [];
        state.pending = null;
        state.lastActionResult = null;
        state.loaded = true;
        renderList();
      }).catch(function (err) {
        state.loading = false;
        state.loaded = true;
        state.enabled = !(err && err.status === 401);
        renderList();
        if (err && err.status !== 401) appendErrorBubble((err && err.message) || 'Could not load the conversation.');
      }).then(function () { updateControls(); });
    }

    function syncSessionId() {
      request('chat/session').then(function (data) {
        if (data && data.session && data.session.id) state.sessionId = data.session.id;
      }).catch(function () {});
    }

    function submit() {
      if (!state.enabled || state.loading || state.confirming || state.composing) return;
      var text = input.value.trim();
      if (!text) return;
      if (text.length > MAX_TEXT) { toast('Message must be under 4000 characters.'); return; }

      sendCounter += 1;
      var localMsg = { id: 'local-' + Date.now(), role: 'user', content: text, created_at: new Date().toISOString() };
      input.value = '';
      autoGrow();
      state.messages = state.messages.concat([localMsg]);
      state.pending = null;
      state.lastActionResult = null;
      state.loading = true;
      renderList();
      list.appendChild(typingRow());
      updateControls();
      scrollToBottom();

      var body = state.sessionId ? { session_id: state.sessionId, text: text } : { text: text };
      request('chat/message', { method: 'POST', body: body }).then(function (data) {
        state.loading = false;
        if (data && Array.isArray(data.messages) && data.messages.length) {
          state.messages = data.messages;
        } else if (data && typeof data.reply === 'string') {
          state.messages = state.messages.concat([{ id: 'local-' + Date.now(), role: 'assistant', content: data.reply, created_at: new Date().toISOString() }]);
        }
        state.pending = data && data.pending_action ? data.pending_action : null;
        state.lastActionResult = data && data.action_result ? data.action_result : null;
        renderList();
        if (!state.sessionId) syncSessionId();
      }).catch(function (err) {
        state.loading = false;
        state.messages = state.messages.filter(function (m) { return m !== localMsg; });
        if (!input.value) { input.value = text; autoGrow(); }
        renderList();
        if (err && err.status === 401) return;
        var message = (err && err.message) || 'Network error. Please try again.';
        appendErrorBubble(message);
        toast(message);
      });
    }

    function setPendingButtonsDisabled(disabled) {
      var buttons = state.pendingButtons;
      if (!buttons) return;
      buttons.yes.disabled = disabled;
      buttons.no.disabled = disabled;
    }

    function decide(confirm) {
      var pending = state.pending;
      if (!pending || state.confirming) return;
      state.confirming = true;
      setPendingButtonsDisabled(true);
      updateControls();
      request('chat/confirm', { method: 'POST', body: { pending_action_id: pending.id, confirm: Boolean(confirm) } }).then(function (data) {
        state.pending = null;
        state.confirming = false;
        if (data && data.cancelled) {
          appendLocalAssistant('Okay, I cancelled that.');
          toast('Cancelled.');
          return;
        }
        if (data && Array.isArray(data.messages) && data.messages.length) {
          state.messages = data.messages;
          renderList();
          scrollToBottom();
        } else if (data) {
          var text = data.ok_result ? ('Done: ' + (data.summary || '')) : (data.error || 'Action failed.');
          appendLocalAssistant(text);
        }
        toast(data && data.ok_result === false ? (data.error || 'Action failed.') : 'Action completed.');
      }).catch(function (err) {
        state.confirming = false;
        if (err && err.status === 401) return;
        var status = (err && err.status) || 0;
        var message = (err && err.message) || 'Network error. Please try again.';
        if (status === 400 || status === 403 || status === 404) {
          state.pending = null;
          renderList();
          appendErrorBubble(message);
          toast(message);
        } else {
          setPendingButtonsDisabled(false);
          updateControls();
          appendErrorBubble(message);
          toast(message);
        }
      });
    }

    function resetConversation() {
      if (!state.enabled || state.loading || state.confirming || state.composing) return;
      resetBtn.disabled = true;
      request('chat/session/reset', { method: 'POST', body: {} }).then(function () {
        state.sessionId = null;
        state.messages = [];
        state.pending = null;
        state.lastActionResult = null;
        if (state.composeType) closeCompose();
        renderList();
        toast('Started a new conversation.');
        if (!input.disabled) { try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); } }
      }).catch(function (err) {
        if (err && err.status === 401) return;
        toast((err && err.message) || 'Could not start a new conversation.');
      }).then(function () { updateControls(); });
    }

    function open() {
      if (state.open) return;
      state.open = true;
      panel.hidden = false;
      fab.setAttribute('aria-expanded', 'true');
      if (!state.loaded) loadHistory();
      else { renderList(); }
      setTimeout(function () {
        if (!state.open || input.disabled) return;
        try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
      }, 60);
    }

    function close() {
      if (!state.open) return;
      if (state.composeType) closeCompose();
      state.open = false;
      panel.hidden = true;
      fab.setAttribute('aria-expanded', 'false');
      try { fab.focus({ preventScroll: true }); } catch (e) {}
    }

    function toggle() {
      if (state.open) close(); else open();
    }

    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape' || !state.open) return;
      if (state.composeType) { closeCompose(); return; }
      close();
    });

    renderList();
    window.HumanizerAssistant = { open: open, close: close, toggle: toggle };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
