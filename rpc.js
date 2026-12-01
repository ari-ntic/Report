/*
- Preserve the existing google.script.run call sites on GitHub Pages.
- Google executes server functions in its own HTML Service frame. Messages are
- bound to one random channel, one approved origin, and one pinned frame source.
- No automatic write retries: existing submission/operation IDs remain in charge.
 */
(() => {
  'use strict';
  const config = window.REPORT_CONFIG;
  const allowed = new Set(config?.methods || []);
  const pending = new Map();
  const channel = crypto.randomUUID().replaceAll('-', '');
  let frame, peer, peerOrigin, connectTimer, connectionPromise, resolveConnection, rejectConnection;
  let nextId = 0;

  function notice(message) {
    if (!document.body) return;
    let box = document.getElementById('reportConnectionNotice');
    if (!box) {
      box = document.createElement('div');
      box.id = 'reportConnectionNotice';
      box.setAttribute('role', 'alert');
      /* z-index 35000 agar tampil DI ATAS layar login (#reportLogin z-index: 30000) */
      box.style.cssText = 'position:fixed;bottom:16px;left:16px;right:16px;max-width:520px;margin:auto;z-index:35000;padding:14px 16px;border:1px solid #f59e0b;border-radius:12px;background:#fffbeb;color:#78350f;font:13px/1.6 system-ui;box-shadow:0 10px 25px rgba(0,0,0,0.25);text-align:center';
      document.body.append(box);
    }
    box.replaceChildren();
    const text = document.createElement('div');
    text.style.marginBottom = '10px';
    text.textContent = message;

    const hint = document.createElement('div');
    hint.style.cssText = 'font-size:12px;color:#92400e;margin-bottom:10px';
    hint.textContent = '※ 別端末やSafari等で接続できない場合は、一度下の「Google接続を開く」を押してから再読み込みしてください。 / On a new device or Safari, open the Google connection link once, then reload.';

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;justify-content:center;flex-wrap:wrap';

    const old = document.createElement('a');
    old.href = config.endpoint;
    old.textContent = '1. Google接続を開く / Open Google connection';
    old.target = '_blank';
    old.rel = 'noopener';
    old.style.cssText = 'display:inline-flex;align-items:center;min-height:38px;padding:6px 12px;border-radius:8px;background:#d97706;color:#fff;text-decoration:none;font-weight:600';

    const reload = document.createElement('button');
    reload.type = 'button';
    reload.textContent = '2. 再読み込み / Reload';
    reload.style.cssText = 'min-height:38px;padding:6px 14px;border-radius:8px;border:1px solid #d97706;background:#fff;color:#78350f;font-weight:600;cursor:pointer';
    reload.onclick = () => location.reload();

    actions.append(old, reload);
    box.append(text, hint, actions);
  }

  function resetBridge(error, showNotice = false) {
    clearTimeout(connectTimer);
    connectTimer = 0;
    const reject = rejectConnection;
    resolveConnection = null;
    rejectConnection = null;
    frame?.remove();
    frame = null;
    peer = null;
    peerOrigin = '';
    connectionPromise = null;
    if (showNotice && error) notice(error.message);
    if (reject) reject(error);
  }

  function connect() {
    if (peer) return Promise.resolve();
    if (connectionPromise) return connectionPromise;
    let resolve, reject;
    const attempt = new Promise((res, rej) => { resolve = res; reject = rej; });
    connectionPromise = attempt;
    resolveConnection = resolve;
    rejectConnection = reject;
    try {
      const url = new URL(config.endpoint);
      if (url.origin !== 'https://script.google.com' || !url.pathname.endsWith('/exec')) throw Error('Invalid report endpoint');
      url.searchParams.set('page', 'github-bridge');
      url.searchParams.set('channel', channel);
      url.searchParams.set('origin', location.origin);
      frame = document.createElement('iframe');
      frame.title = 'Google Sheets and Drive connection';
      frame.setAttribute('aria-hidden', 'true');
      frame.tabIndex = -1;
      frame.style.cssText = 'position:fixed;width:2px;height:2px;right:0;bottom:0;border:0;opacity:.01;pointer-events:none';
      frame.src = url.href;
      document.body.append(frame);
      const timeoutMs = Math.min(Number(config.connectTimeoutMs) || 12000, 15000);
      connectTimer = setTimeout(() => resetBridge(Error('Google 接続を確認できません。ブラウザがサードパーティCookieをブロックしている可能性があります。 / Could not connect to Google (third-party cookies may be blocked).'), true), timeoutMs);
    } catch (error) {
      resetBridge(error, true);
    }
    attempt.catch(() => {});
    return attempt;
  }

  window.addEventListener('message', event => {
    const msg = event.data;
    if (!msg || msg.channel !== channel || msg.protocol !== 'ntic-report-v1') return;
    if (msg.type === 'ready') {
      let bridgeOrigin;
      try { bridgeOrigin = new URL(event.origin); } catch (_) { return; }
      if (peer || !event.source || event.source !== frame?.contentWindow || bridgeOrigin.protocol !== 'https:' || !/^[a-z0-9-]+-script\.googleusercontent\.com$/.test(bridgeOrigin.hostname)) return;
      if (msg.version !== config.version) {
        resetBridge(Error('Report connection version mismatch'), true);
        return;
      }
      peer = event.source;
      peerOrigin = event.origin;
      clearTimeout(connectTimer);
      connectTimer = 0;
      document.getElementById('reportConnectionNotice')?.remove();
      const resolve = resolveConnection;
      resolveConnection = null;
      rejectConnection = null;
      if (resolve) resolve();
      return;
    }
    if (event.source !== peer || event.origin !== peerOrigin || msg.type !== 'result') return;
    const job = pending.get(msg.id);
    if (!job) return;
    clearTimeout(job.timer);
    pending.delete(msg.id);
    if (msg.ok) job.resolve(msg.result);
    else job.reject(Object.assign(Error(msg.error?.message || 'Report request failed'), { code: msg.error?.code }));
  });

  async function transport(method, args, token, onSent) {
    if (!allowed.has(method)) throw Error('Unsupported report function: ' + method);
    if (document.readyState === 'loading') await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
    await connect();
    return new Promise((resolve, reject) => {
      const id = channel + '_' + (++nextId);
      const authCall = method === 'getReportSession' || method === 'requestReportAccess';
      const configuredTimeout = authCall ? (Number(config.authRequestTimeoutMs) || 30000) : Number(config.requestTimeoutMs) || 180000;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(Error('結果を確認できませんでした。接続を確認して再試行してください。 / The server did not respond. Check the connection and retry.'));
      }, Math.min(configuredTimeout, authCall ? 30000 : 180000));
      pending.set(id, { resolve, reject, timer });
      try {
        peer.postMessage({ protocol: 'ntic-report-v1', type: 'call', channel, id, method, args, token }, peerOrigin);
        if (typeof onSent === 'function') onSent();
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        reject(error);
      }
    });
  }

  window.ReportAuth.setValidator((token, onSent) => transport('getReportSession', [], token, onSent));
  window.ReportAuth.setAccessTransport?.((method, args, token) => transport(method, args, token));

  async function invoke(method, args) {
    const token = await window.ReportAuth.token();
    try {
      return await transport(method, args, token);
    } catch (error) {
      if (/AUTH_(?:INVALID|EXPIRED|REQUIRED)/.test(error.message)) window.ReportAuth.invalidate();
      throw error;
    }
  }

  function runner(success, failure, userObject) {
    return new Proxy(Object.create(null), {
      get(_target, method) {
        if (method === 'withSuccessHandler') return fn => runner(fn, failure, userObject);
        if (method === 'withFailureHandler') return fn => runner(success, fn, userObject);
        if (method === 'withUserObject') return value => runner(success, failure, value);
        if (typeof method !== 'string' || method === 'then') return undefined;
        return (...args) => {
          invoke(method, args).then(result => {
            if (typeof success === 'function') success(result, userObject);
          }, error => {
            if (typeof failure === 'function') failure(error, userObject);
            else console.error(error);
          });
        };
      }
    });
  }

  window.google = window.google || {};
  window.google.script = window.google.script || {};
  window.google.script.run = runner();

  window.addEventListener('pagehide', () => {
    for (const job of pending.values()) {
      clearTimeout(job.timer);
      job.reject(Error('Page closed; result unconfirmed'));
    }
    pending.clear();
    resetBridge(Error('Page closed; connection reset'), false);
  });
})();
