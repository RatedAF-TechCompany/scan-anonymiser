/* JustRemoveNames: email gate for bulk batches of 6+ clean copies (1-5 files stay free with no email) (v25).
   Self-contained: injects its own Moremi-styled dialog and CSS. chat.js calls four small hooks:
     JRNGate.locked(r)      true when this reply is a bulk batch of 6+ and this browser has not verified its email yet
     JRNGate.preview(file)  -> Promise<canvas>: a small, blurred copy of a clean image (the full-res blob URL is never put in the page)
     JRNGate.hold(r)        after a locked reply is drawn: marks it and opens the popup once concealment has finished
     JRNGate.require(r, fn) runs fn now if unlocked, otherwise opens the popup (the action is not run)
   On success it stores {v, token, email, name, at} in localStorage (permanent on this browser) and fires 'jrn-gate-unlocked'.
   The scans themselves never leave the device: only the name, email and code go to share.justremovenames.com. */
(() => {
'use strict';
const KEY = 'jrn-gate-verified';
const API = String(window.JRN_GATE_API || (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '' : 'https://share.justremovenames.com')).replace(/\/$/, '');
const EMAIL_RE = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const held = new Set();          // locked replies waiting to be redrawn
let verifiedMem = null, dlg = null, step = 1, pendingEmail = '', pendingName = '', opener = null, resendAt = 0, resendT = 0;

function readVerified() {
  if (verifiedMem) return verifiedMem;
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (v && v.v === 1) return (verifiedMem = v); } catch {}
  return null;
}
const isVerified = () => !!readVerified();
function saveVerified(v) { verifiedMem = v; try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} }
const locked = r => !!(r && r.files && r.files.length > 5 && !isVerified());

// ---------- blurred previews ----------
async function preview(file) {
  const c = document.createElement('canvas'); c.className = 'jg-blur'; c.setAttribute('aria-hidden', 'true');
  const W = 72; let bmp = null;
  try {
    if (/^video\//.test(file.type)) bmp = await videoFrame(file); else bmp = await createImageBitmap(file);
    const ratio = bmp.height / bmp.width || 1, H = Math.max(24, Math.min(120, Math.round(W * ratio)));
    c.width = W; c.height = H;
    const x = c.getContext('2d'); x.filter = 'blur(3px)'; x.drawImage(bmp, -6, -6, W + 12, H + 12);
  } catch {
    c.width = W; c.height = 54; const x = c.getContext('2d'); x.fillStyle = '#D9D4C8'; x.fillRect(0, 0, W, 54);
  } finally { try { bmp && bmp.close && bmp.close(); } catch {} }
  return c;
}
function videoFrame(file) {
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(file), v = document.createElement('video');
    const done = (fn, a) => { clearTimeout(t); URL.revokeObjectURL(u); fn(a); };
    const t = setTimeout(() => done(rej, new Error('timeout')), 8000);
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.onloadeddata = () => { try { const c = document.createElement('canvas'); c.width = v.videoWidth || 72; c.height = v.videoHeight || 54; c.getContext('2d').drawImage(v, 0, 0); done(res, c); } catch (e) { done(rej, e); } };
    v.onerror = () => done(rej, new Error('video'));
    v.src = u + '#t=0.1';
  });
}

// ---------- styles (Moremi palette) ----------
const CSS = `
.jg{border:0;padding:0;margin:auto auto 0;width:100%;max-width:100%;border-radius:24px 24px 0 0;background:#FCFAF4;color:#0A0A0A;font-family:"Nunito Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;box-shadow:0 -8px 40px rgb(0 0 0 / .18)}
@media (min-width:640px){.jg{margin:auto;max-width:420px;border-radius:24px;box-shadow:0 20px 60px rgb(0 0 0 / .22)}}
.jg::backdrop{background:rgb(250 245 234 / .35);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px)}
.jg-in{padding:26px 22px calc(22px + env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:14px}
.jg h2{margin:0;font-size:1.3125rem;font-weight:700;letter-spacing:-.01em;line-height:1.25}
.jg-p{margin:0;font-size:.9375rem;line-height:1.5;color:#65635F}
.jg-p b{color:#0A0A0A;font-weight:600;overflow-wrap:anywhere}
.jg-f{display:flex;flex-direction:column;gap:6px;font-size:.8125rem;font-weight:600;color:#65635F}
.jg-f input{font:400 1rem/1.3 inherit;min-height:50px;padding:0 16px;border:1px solid #E5E5E5;border-radius:14px;color:#0A0A0A;background:#fff;box-sizing:border-box;width:100%}
.jg-f input:focus{outline:2px solid #01D388;outline-offset:0;border-color:#01D388}
.jg-code input{font-size:1.5rem;font-weight:700;letter-spacing:.45em;text-align:center;padding-left:.45em}
.jg-err{margin:0;font-size:.8438rem;color:#B42318}
.jg [hidden]{display:none!important}
.jg-go{appearance:none;border:0;min-height:50px;border-radius:999px;background:#01D388;color:#1F2937;font:700 1rem/1 inherit;cursor:pointer;margin-top:2px}
.jg-go:hover{background:#00BF7A}
.jg-go:disabled{opacity:.6;cursor:default}
.jg-go:focus-visible,.jg-lnk:focus-visible{outline:2px solid #0B7A55;outline-offset:2px}
.jg-links{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
.jg-lnk{appearance:none;background:none;border:0;padding:6px 0;font:600 .875rem/1.2 inherit;color:#0B7A55;cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.jg-lnk:disabled{color:#8C8981;text-decoration:none;cursor:default}
.jg-step{display:flex;flex-direction:column;gap:14px}
.c-grid.jg-locked .c-cell{background:#E9E4D8;cursor:pointer;overflow:hidden}
.c-grid.jg-locked .c-cell .c-tile{display:none}
.c-grid.jg-locked .c-cell canvas.jg-blur{width:100%;height:100%;object-fit:cover;display:block;filter:blur(7px);transform:scale(1.15)}
.c-grid.jg-locked.n1 .c-cell canvas.jg-blur{height:auto}
.c-acts.jg-acts-locked .c-btn{opacity:.72}
`;

function build() {
  if (dlg) return dlg;
  const st = document.createElement('style'); st.id = 'jg-css'; st.textContent = CSS; document.head.appendChild(st);
  dlg = document.createElement('dialog'); dlg.className = 'jg'; dlg.id = 'jrnGate';
  dlg.setAttribute('aria-labelledby', 'jgT'); dlg.setAttribute('aria-modal', 'true');
  dlg.innerHTML = `
  <div class="jg-in">
    <form class="jg-step" id="jgS1" novalidate>
      <h2 id="jgT">Get your clean copies</h2>
      <p class="jg-p">Enter your name and email. We'll send you a 6-digit code.</p>
      <label class="jg-f"><span>Name</span><input id="jgName" name="name" autocomplete="name" maxlength="80" required></label>
      <label class="jg-f"><span>Email</span><input id="jgEmail" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="name@example.com" required></label>
      <p class="jg-err" id="jgErr1" role="alert" hidden></p>
      <button type="submit" class="jg-go" id="jgSend">Send verification code</button>
    </form>
    <form class="jg-step" id="jgS2" novalidate hidden>
      <h2 id="jgT2">Enter your code</h2>
      <p class="jg-p">We sent a 6-digit code to <b id="jgTo"></b>.</p>
      <label class="jg-f jg-code"><span>Verification code</span><input id="jgCode" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="6" placeholder="&#183;&#183;&#183;&#183;&#183;&#183;" required></label>
      <p class="jg-err" id="jgErr2" role="alert" hidden></p>
      <button type="submit" class="jg-go" id="jgVerify">Verify</button>
      <div class="jg-links"><button type="button" class="jg-lnk" id="jgResend">Resend code</button><button type="button" class="jg-lnk" id="jgOther">Use a different email</button></div>
    </form>
  </div>`;
  document.body.appendChild(dlg);
  const $ = id => dlg.querySelector('#' + id);
  dlg.addEventListener('cancel', e => e.preventDefault());            // required: Escape does not close it
  dlg.addEventListener('close', () => { if (!isVerified() && held.size) setTimeout(() => { if (!dlg.open && held.size && !isVerified() && !document.querySelector('dialog[open]')) open(); }, 50); });
  $('jgS1').addEventListener('submit', e => { e.preventDefault(); sendCode(false); });
  $('jgS2').addEventListener('submit', e => { e.preventDefault(); verify(); });
  $('jgCode').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); if (e.target.value.length === 6) verify(); });
  $('jgResend').addEventListener('click', () => sendCode(true));
  $('jgOther').addEventListener('click', () => { showStep(1); setTimeout(() => $('jgEmail').focus(), 30); });
  return dlg;
}
const $ = id => dlg.querySelector('#' + id);
function err(n, msg) { const e = $('jgErr' + n); e.textContent = msg || ''; e.hidden = !msg; }
function showStep(n) {
  step = n; $('jgS1').hidden = n !== 1; $('jgS2').hidden = n !== 2;
  dlg.setAttribute('aria-labelledby', n === 1 ? 'jgT' : 'jgT2');
  if (n === 2) { $('jgTo').textContent = pendingEmail; $('jgCode').value = ''; tickResend(); }
}
function tickResend() {
  clearTimeout(resendT); const b = $('jgResend'), left = Math.ceil((resendAt - Date.now()) / 1000);
  if (left > 0) { b.disabled = true; b.textContent = 'Resend code in ' + left + 's'; resendT = setTimeout(tickResend, 1000); }
  else { b.disabled = false; b.textContent = 'Resend code'; }
}
function open() {
  build(); if (dlg.open) return;
  opener = document.activeElement;
  showStep(pendingEmail && step === 2 ? 2 : 1);
  if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  try { window.jrnEv && jrnEv('gate_prompt'); } catch (e) {}   // analytics: anonymous count only
  setTimeout(() => { const f = step === 2 ? $('jgCode') : ($('jgName').value ? $('jgEmail') : $('jgName')); try { f.focus({preventScroll: true}); } catch {} }, 40);
}

async function post(path, body) {
  let res;
  try { res = await fetch(API + path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), credentials: 'omit'}); }
  catch { throw new Error('No connection. Check your internet and try again.'); }
  let data = null; try { data = await res.json(); } catch {}
  if (!res.ok || !data || data.ok === false) { const e = new Error((data && data.error) || 'Something went wrong. Try again.'); e.status = res.status; e.data = data; throw e; }
  return data;
}

async function sendCode(resend) {
  const name = $('jgName').value.trim().replace(/\s+/g, ' '), email = $('jgEmail').value.trim().toLowerCase();
  const n = resend ? 2 : 1;
  if (!resend) {
    if (!name) { err(1, 'Enter your name.'); $('jgName').focus(); return; }
    if (!EMAIL_RE.test(email)) { err(1, 'Enter an email address, like name@example.com.'); $('jgEmail').focus(); return; }
  } else if (Date.now() < resendAt) return;
  err(n, '');
  const btn = resend ? $('jgResend') : $('jgSend'); btn.disabled = true; if (!resend) btn.textContent = 'Sending…';
  try {
    await post('/api/gate/send-code', {name: resend ? pendingName : name, email: resend ? pendingEmail : email});
    try { window.jrnEv && jrnEv('gate_sent'); } catch (e) {}   // analytics: anonymous count only
    if (!resend) { pendingName = name; pendingEmail = email; }
    resendAt = Date.now() + 30000;
    showStep(2); setTimeout(() => $('jgCode').focus(), 30);
  } catch (e) { err(n, e.message); }
  finally { if (!resend) { btn.disabled = false; btn.textContent = 'Send verification code'; } else tickResend(); }
}

let verifying = false;
async function verify() {
  if (verifying) return;
  const code = $('jgCode').value.trim();
  if (!/^\d{6}$/.test(code)) { err(2, 'Enter the 6-digit code from the email.'); $('jgCode').focus(); return; }
  err(2, ''); verifying = true; const btn = $('jgVerify'); btn.disabled = true; btn.textContent = 'Checking…';
  try {
    const data = await post('/api/gate/verify-code', {email: pendingEmail, code});
    saveVerified({v: 1, token: String(data.token || ''), email: pendingEmail, name: pendingName, at: new Date().toISOString()});
    try { window.jrnEv && jrnEv('gate_verified'); } catch (e) {}   // analytics: anonymous count only
    unlock();
  } catch (e) { err(2, e.message); $('jgCode').select(); }
  finally { verifying = false; btn.disabled = false; btn.textContent = 'Verify'; }
}

function unlock() {
  clearTimeout(resendT);
  if (dlg && dlg.open) dlg.close();
  const list = [...held]; held.clear();
  for (const r of list) { try { r._jgRedraw && r._jgRedraw(); } catch (e) { console.error(e); } }
  document.dispatchEvent(new CustomEvent('jrn-gate-unlocked'));
  try { if (opener && opener.isConnected) opener.focus({preventScroll: true}); } catch {}
}

function hold(r, redraw) {
  if (!locked(r)) { held.delete(r); return; }
  r._jgRedraw = redraw; held.add(r);
  setTimeout(() => { if (held.size && !isVerified() && !document.querySelector('dialog[open]')) open(); }, 350);
}
function require_(r, fn) {
  if (!locked(r)) { fn(); return true; }
  hold(r, r._jgRedraw); open(); return false;   // the person taps Download / Share again once unlocked
}

// other tabs: if another tab verifies, unlock here too
window.addEventListener('storage', e => { if (e.key === KEY && e.newValue && !verifiedMem) { verifiedMem = null; if (isVerified()) unlock(); } });

window.JRNGate = {locked, preview, hold, require: require_, isVerified, open, key: KEY};
})();
