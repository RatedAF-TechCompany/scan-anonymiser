/* Just Remove Names: share links.
   After the app has made the anonymised outputs, this uploads ONLY those outputs to share.justremovenames.com
   and shows a link anyone can open to download them. Links and files are deleted automatically after 24 hours (v14).
   v14: one tap makes the link AND copies it: the app calls JRNShare.armCopy() inside the tap, then JRNShare.request(files, {anonymised: true, copy: arm}).
     The link people get is on our own domain: https://justremovenames.com/s/#<id> (the page loads the files from the Worker).
   v9b: nothing is uploaded on download. A link is made only when the user taps "Create share link", which calls
     window.JRNShare.request(files, {anonymised: true})   or dispatches
     document.dispatchEvent(new CustomEvent('jrn:share-request', {detail: {files, anonymised: true}}));
   files: array of File/Blob objects that are already anonymised (never the originals).
   The same files array asked twice just shows the existing link again (no second upload). */
(function () {
  'use strict';
  const API = (window.JRN_SHARE_API || 'https://share.justremovenames.com').replace(/\/$/, '');
  const TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'];
  const MAX_FILES = 100, MAX_FILE = 50 * 1024 * 1024, MAX_SHARE = 100 * 1024 * 1024;
  const STORE = 'jrn-share-links';
  const made = new WeakMap();   // files array -> link already made for it
  let panel = null, current = null, run = 0;
  // the link people copy lives on our own domain; the Worker's own page share.justremovenames.com/<id> keeps working for older links
  const SITE = /(^|\.)justremovenames\.com$/.test(location.hostname) ? 'https://justremovenames.com' : /^https?:$/.test(location.protocol) ? location.origin : '';
  const pageLink = (id, fallback) => SITE ? SITE + '/s/#' + id : fallback;
  function inText(iso) { const ms = Date.parse(iso) - Date.now(); if (!(ms > 0)) return 'now'; if (ms >= 23.5 * 3600000 && ms <= 24.5 * 3600000) return '24 hours'; const h = Math.round(ms / 3600000); return h >= 48 ? Math.round(h / 24) + ' days' : h >= 2 ? h + ' hours' : ms >= 5400000 ? '2 hours' : Math.max(1, Math.round(ms / 60000)) + ' minutes'; }
  // Start the clipboard write INSIDE the tap (Safari and Chrome only allow it then); the text arrives later when the link exists.
  function armCopy() {
    let ok, no; const text = new Promise((a, b) => { ok = a; no = b; }); text.catch(() => {});
    let wrote = null;
    try { if (navigator.clipboard && navigator.clipboard.write && window.ClipboardItem) { const blob = text.then(u => new Blob([u], {type: 'text/plain'})); blob.catch(() => {}); wrote = navigator.clipboard.write([new ClipboardItem({'text/plain': blob})]).then(() => true, () => false); } } catch { wrote = null; }
    return {
      async resolve(url) {
        ok(url); let done = wrote ? await wrote : false;
        if (!done) { try { await navigator.clipboard.writeText(url); done = true; } catch { done = legacyCopy(url); } }
        return done;
      },
      cancel() { no(new Error('cancelled')); }
    };
  }
  function legacyCopy(t) { try { const a = el('textarea'); a.value = t; a.setAttribute('readonly', ''); a.style.cssText = 'position:fixed;left:-9999px;top:0'; document.body.appendChild(a); a.select(); const r = document.execCommand('copy'); a.remove(); return !!r; } catch { return false; } }

  const css = `
.jrn-share{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:2147483000;width:min(560px,calc(100vw - 32px));
  background:var(--card,#1F1F1F);color:var(--white,#fff);border:var(--bw-ctl,3px) solid var(--line,#4A4A4A);border-radius:20px;padding:16px;
  font-family:var(--font,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif);box-shadow:0 12px 40px rgba(0,0,0,.6)}
.jrn-share[hidden]{display:none}
.jrn-share-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 8px}
.jrn-share-title{font-weight:700;font-size:1rem;margin:0}
.jrn-share-x{appearance:none;background:none;border:0;color:var(--mut,#B3B3B3);font-size:1.5rem;line-height:1;width:48px;height:48px;margin:-12px -12px -12px 0;cursor:pointer;border-radius:12px}
.jrn-share-msg{color:var(--mut,#B3B3B3);font-size:.875rem;margin:0 0 12px;line-height:1.4}
.jrn-share-bar{height:6px;background:var(--line,#4A4A4A);border-radius:3px;overflow:hidden;margin:0 0 4px}
.jrn-share-bar>i{display:block;height:100%;width:0;background:var(--white,#fff);transition:width .2s}
.jrn-share-url{display:block;width:100%;min-height:48px;padding:0 12px;margin:0 0 12px;border-radius:12px;border:0;background:var(--field,#F3F3F3);color:var(--black,#000);
  font:500 .9375rem var(--font-mono,ui-monospace,Menlo,Consolas,monospace);text-overflow:ellipsis}
.jrn-share-row{display:flex;gap:8px;flex-wrap:wrap}
.jrn-share-btn{flex:1 1 0;min-width:96px;min-height:48px;padding:0 16px;border-radius:12px;border:var(--bw-ctl,3px) solid var(--white,#fff);background:var(--black,#000);color:var(--white,#fff);
  font:600 1rem var(--font,inherit);cursor:pointer}
.jrn-share-btn.jrn-share-pri{background:var(--white,#fff);color:var(--black,#000)}
.jrn-share-btn:focus-visible,.jrn-share-x:focus-visible,.jrn-share-url:focus-visible{outline:3px solid var(--accent,#276EF1);outline-offset:2px}
.jrn-share-link{appearance:none;background:none;border:0;padding:8px 0 0;color:var(--mut,#B3B3B3);font:400 .875rem var(--font,inherit);text-decoration:underline;cursor:pointer}
@media (prefers-reduced-motion:reduce){.jrn-share-bar>i{transition:none}}`;

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function ensurePanel() {
    if (panel) return panel;
    const st = el('style'); st.textContent = css; document.head.appendChild(st);
    panel = el('section', 'jrn-share'); panel.hidden = true; panel.setAttribute('aria-live', 'polite'); panel.setAttribute('aria-label', 'Share link');
    // v9: sits inline in the page (the #jrn-share-mount at the top of the main column, on both the review and the start page) instead of floating over it; falls back to the page body
    (document.getElementById('jrn-share-mount') || document.body).appendChild(panel);
    return panel;
  }
  function frame(title) {
    const p = ensurePanel(); p.textContent = ''; p.hidden = false;
    if (p.parentNode !== document.body && p.scrollIntoView) { try { p.scrollIntoView({block: 'nearest'}); } catch (e) {} }
    const head = el('div', 'jrn-share-head'); head.appendChild(el('p', 'jrn-share-title', title));
    const x = el('button', 'jrn-share-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.onclick = () => { p.hidden = true; };
    head.appendChild(x); p.appendChild(head); return p;
  }
  const fmtDate = iso => { try { return new Date(iso).toLocaleString(undefined, {day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short'}); } catch { return iso; } };
  const mb = b => (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + ' MB';

  function showProgress(frac, label) {
    const p = frame('Making a share link…');
    p.appendChild(el('p', 'jrn-share-msg', label));
    const bar = el('div', 'jrn-share-bar'), i = el('i'); i.style.width = Math.round(frac * 100) + '%'; bar.appendChild(i); p.appendChild(bar);
  }
  function showError(msg, retry) {
    const p = frame('Share link not made');
    p.appendChild(el('p', 'jrn-share-msg', msg));
    if (retry) { const r = el('div', 'jrn-share-row'), b = el('button', 'jrn-share-btn', 'Try again'); b.type = 'button'; b.onclick = retry; r.appendChild(b); p.appendChild(r); }
  }
  function showLink(res, copied) {
    const p = frame(copied ? 'Link copied' : 'Share link ready');
    p.appendChild(el('p', 'jrn-share-msg', copied ? `Link copied, expires in ${inText(res.expiresAt)}` : `Copy the link below. It expires in ${inText(res.expiresAt)}.`));
    p.appendChild(el('p', 'jrn-share-msg jrn-share-exp', `Anyone with this link can download the anonymised ${res.count === 1 ? 'file' : 'files'} until ${fmtDate(res.expiresAt)}, then they are deleted for good.`));
    const inp = el('input', 'jrn-share-url'); inp.type = 'text'; inp.readOnly = true; inp.value = res.url; inp.setAttribute('aria-label', 'Share link'); inp.onfocus = () => inp.select();
    p.appendChild(inp);
    const row = el('div', 'jrn-share-row');
    const copy = el('button', 'jrn-share-btn jrn-share-pri', 'Copy link'); copy.type = 'button';
    copy.onclick = async () => {
      let ok = false; try { await navigator.clipboard.writeText(res.url); ok = true; } catch { inp.focus(); inp.select(); ok = legacyCopy(res.url); }
      copy.textContent = ok ? 'Copied' : 'Press Ctrl+C to copy'; setTimeout(() => { copy.textContent = 'Copy link'; }, 1600);
    };
    row.appendChild(copy);
    if (navigator.share) {
      const sh = el('button', 'jrn-share-btn', 'Share'); sh.type = 'button';
      sh.onclick = async () => { try { await navigator.share({title: 'Anonymised scans', text: 'Anonymised scans (link expires in ' + inText(res.expiresAt) + ')', url: res.url}); } catch {} };
      row.appendChild(sh);
    }
    p.appendChild(row);
    const del = el('button', 'jrn-share-link', 'Delete this link now'); del.type = 'button';
    del.onclick = async () => {
      del.disabled = true; del.textContent = 'Deleting…';
      try { const r = await fetch(`${API}/api/shares/${res.id}`, {method: 'DELETE', headers: {Authorization: 'Bearer ' + res.token}, mode: 'cors', credentials: 'omit', cache: 'no-store'});
        if (!r.ok && r.status !== 404) throw new Error(); forget(res.id); if (current === res) current = null; if (res.files) made.delete(res.files); frame('Link deleted').appendChild(el('p', 'jrn-share-msg', 'The files were removed from the server.'));
      } catch { del.disabled = false; del.textContent = 'Could not delete. Try again'; }
    };
    p.appendChild(del);
  }
  function remember(res) {   // kept on this device only, so the sender can delete a link early
    try { const now = Date.now(), list = JSON.parse(localStorage.getItem(STORE) || '[]').filter(x => Date.parse(x.expiresAt) > now);
      list.unshift({id: res.id, token: res.token, url: res.url, expiresAt: res.expiresAt}); localStorage.setItem(STORE, JSON.stringify(list.slice(0, 20))); } catch {}
  }
  function forget(id) { try { localStorage.setItem(STORE, JSON.stringify(JSON.parse(localStorage.getItem(STORE) || '[]').filter(x => x.id !== id))); } catch {} }

  async function api(path, opts) {
    const r = await fetch(API + path, {mode: 'cors', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', ...opts});
    let j = null; try { j = await r.json(); } catch {}
    if (!r.ok) { const e = new Error((j && j.error) || `Upload failed (${r.status}).`); e.status = r.status; throw e; }
    return j;
  }

  async function share(input, arm) {
    const files = Array.from(input || []).filter(f => f && typeof f.size === 'number' && TYPES.includes(String(f.type).toLowerCase()));
    if (!files.length) { if (arm) arm.cancel(); return null; }
    const my = ++run;
    if (files.length > MAX_FILES) { if (arm) arm.cancel(); showError(`Share links hold up to ${MAX_FILES} files. Download them instead, or share fewer at a time.`); return null; }
    const big = files.find(f => f.size > MAX_FILE), total = files.reduce((a, f) => a + f.size, 0);
    if (big) { if (arm) arm.cancel(); showError(`${big.name || 'A file'} is ${mb(big.size)}. Share links take files up to ${MAX_FILE / 1048576} MB each.`); return null; }
    if (total > MAX_SHARE) { if (arm) arm.cancel(); showError(`These files add up to ${mb(total)}. A share link holds up to ${MAX_SHARE / 1048576} MB.`); return null; }
    const retry = () => { const a2 = armCopy(); return share(input, a2); };   // key the cache by the caller's array, so a later tap shows this link instead of uploading again
    try {
      showProgress(0, `Uploading ${files.length === 1 ? '1 anonymised file' : files.length + ' anonymised files'} (${mb(total)})`);
      const meta = await api('/api/shares', {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({files: files.map((f, i) => ({name: f.name || `file-${i + 1}`, type: String(f.type).toLowerCase(), size: f.size}))})});
      const auth = {Authorization: 'Bearer ' + meta.token}, CH = meta.chunkSize;
      let sent = 0;
      for (let fi = 0; fi < files.length; fi++) {
        const f = files[fi];
        for (let ci = 0, n = Math.ceil(f.size / CH); ci < n; ci++) {
          if (my !== run) return null;                       // a newer batch replaced this one
          const part = f.slice(ci * CH, Math.min(f.size, (ci + 1) * CH));
          let tries = 0;
          for (;;) {
            try { await api(`/api/shares/${meta.id}/${fi}/${ci}`, {method: 'PUT', headers: {...auth, 'Content-Type': 'application/octet-stream'}, body: part}); break; }
            catch (e) { if (++tries >= 3 || (e.status && e.status < 500 && e.status !== 429)) throw e; await new Promise(r => setTimeout(r, 1500 * tries)); }
          }
          sent += part.size; showProgress(sent / total, `Uploading… ${Math.round(sent / total * 100)}%`);
        }
      }
      const done = await api(`/api/shares/${meta.id}/complete`, {method: 'POST', headers: auth});
      const res = {id: meta.id, token: meta.token, url: pageLink(meta.id, done.pageUrl || meta.pageUrl || done.url), workerUrl: done.url, expiresAt: done.expiresAt, count: files.length, files: input};
      if (my !== run) { if (arm) arm.cancel(); return null; }
      current = res; remember(res); try { made.set(input, res); } catch {}
      const copied = arm ? await arm.resolve(res.url) : false; res.copied = copied;
      if (my !== run) return null;
      showLink(res, copied);
      document.dispatchEvent(new CustomEvent('jrn:share-ready', {detail: {url: res.url, expiresAt: res.expiresAt}}));
      return {url: res.url, expiresAt: res.expiresAt, copied};
    } catch (e) {
      if (arm) arm.cancel();
      if (my === run) showError(navigator.onLine === false ? 'You are offline. The files are still on your device.' : (e && e.message) || 'Upload failed.', retry);
      return null;
    }
  }

  let inflight = null;
  // Only outputs the app marks as anonymised. Same batch again: show the link already made instead of uploading again.
  function request(files, opts) {
    const arm = opts && opts.copy || null;
    if (!files || !opts || opts.anonymised !== true) { if (arm) arm.cancel(); return Promise.resolve(null); }
    const prev = typeof files === 'object' ? made.get(files) : null;
    if (prev && Date.parse(prev.expiresAt) > Date.now()) { return (arm ? arm.resolve(prev.url) : Promise.resolve(false)).then(c => { prev.copied = c; showLink(prev, c); return {url: prev.url, expiresAt: prev.expiresAt, copied: c}; }); }
    if (inflight && inflight.files === files) { if (arm) arm.cancel(); return inflight.p; }
    const p = share(files, arm).finally(() => { if (inflight && inflight.p === p) inflight = null; });
    inflight = {files, p}; return p;
  }
  function reset() { run++; inflight = null; current = null; if (panel) { panel.hidden = true; panel.textContent = ''; } }
  document.addEventListener('jrn:share-request', e => { const d = e && e.detail; if (d) request(d.files, {anonymised: d.anonymised}); });
  const doneFor = files => { try { const r = files && made.get(files); return !!(r && Date.parse(r.expiresAt) > Date.now()); } catch { return false; } };
  window.JRNShare = {request, reset, doneFor, armCopy, get current() { return current ? {url: current.url, expiresAt: current.expiresAt} : null; }, API};
})();
