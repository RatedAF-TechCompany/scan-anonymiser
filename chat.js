/* JustRemoveNames v21: the chat (v21: Google Drive links pasted into the composer, see drive.js; v20: opt-in "Black out all text" switch, see allText below).
   Works like a chat app: tap + (or drop / paste) to add scans, press send. The scans show as a sent message, are anonymised on this device by the
   unchanged v16 engine (window.__scanAnon), then the sent message with the originals is deleted from the page and the clean copies come back as a
   reply with Download all, Email and Copy link. Everything else (sizes, watermark, blank-out toggles, manual boxes, crop, arrows, text, undo, the
   before/after eye) is in the v16 editor, which opens as a sheet from the tune button or Edit.
   Nothing is uploaded unless the user taps Email or Copy link; then only the anonymised copies go to the 24-hour share service (share.js). */
(() => {
'use strict';
const A = window.__scanAnon; if (!A) return;
const $ = id => document.getElementById(id);
const chatEl = $('chat'), body = $('cBody'), logEl = $('cLog'), ED = $('editor');
// v18: Moremi-style layout. While nothing is in the log the hero and composer sit in the middle of the page; once something is sent the chat flows above and the composer drops to the bottom.
const syncEmpty = () => chatEl.classList.toggle('is-empty', !logEl.children.length);
syncEmpty(); new MutationObserver(syncEmpty).observe(logEl, {childList: true});
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hhmm = () => new Date().toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'});
const ic = id => '<svg class="ci" aria-hidden="true"><use href="#' + id + '"/></svg>';
const PLAY = '<span class="c-play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 4.5v15L19 12z"/></svg></span>';
function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const plural = (n, a, b) => n === 1 ? a : (b || a + 's');
const isTextField = t => !!(t && t.closest && t.closest('input:not([type=file]),textarea,select,[contenteditable="true"]'));
const live = new Set();
const mkUrl = b => { const u = URL.createObjectURL(b); live.add(u); return u; };
const freeUrl = u => { if (!u) return; try { URL.revokeObjectURL(u); } catch {} live.delete(u); };

// ---------- state ----------
const tray = [];                 // {file, kind, url}
let chain = Promise.resolve(), busy = 0, shareInflight = 0, latest = null, seq = 0;
let redact = {clinic: true, sonographer: true};       // the blank-out choices, kept for this visit
let failedBatchAllText = false;   // the last batch returned nothing and was sent with "Black out all text" on

// ---------- v24: "Black out all text" (opt-in, always OFF by default on every page load) ----------
// The engine's detection list (img.dets) holds every text region it found: the identifiers it covers (on) and the readouts, measurements,
// labels and annotations it keeps (keep, off), plus text-like marks it could not read. With the switch on, every one of them is switched on
// and given a little more padding, just before the clean copies are made. The engine and detection files are unchanged.
const ALLTEXT_KEY = 'jrn-blackout-all-text';
try { localStorage.removeItem(ALLTEXT_KEY); } catch {}
const allTextEl = $('cAllText');
let allText = false;
const allTextOn = () => !!(allTextEl ? allTextEl.checked : allText);
if (allTextEl) {
  allTextEl.checked = false;
  allTextEl.addEventListener('change', () => { allText = allTextEl.checked; T.events.push('alltext-' + (allText ? 'on' : 'off')); if (allText) { try { window.jrnEv && jrnEv('alltext_on'); } catch (e) {} } });
  window.addEventListener('pageshow', () => { if (!allText) allTextEl.checked = false; });
}
function padAllText(img, d) {
  const W = img.w, H = img.h, R = d.raw || d;
  let x0 = Math.min(d.x, R.x) * W, y0 = Math.min(d.y, R.y) * H, x1 = Math.max(d.x + d.w, R.x + R.w) * W, y1 = Math.max(d.y + d.h, R.y + R.h) * H;
  const lh = Math.max(4, Math.min(R.h * H || Infinity, d.h * H));
  const px = Math.max(3, 0.35 * lh), py = Math.max(2, 0.25 * lh);   // OCR boxes can cut off the edge of a letter: grow past it
  x0 = Math.max(0, x0 - px); y0 = Math.max(0, y0 - py); x1 = Math.min(W, x1 + px); y1 = Math.min(H, y1 + py);
  d.x = x0 / W; d.y = y0 / H; d.w = (x1 - x0) / W; d.h = (y1 - y0) / H;
}
function applyAllText(imgs) {
  for (const img of imgs) for (const d of img.dets || []) {
    if (d.allText) { d.on = true; continue; }
    d.wasOn = !!d.on;   // v20: clips use this to tell identifiers from kept labels / speckle misreads
    d.allText = true; d.on = true; d.user = true;   // user: a later rebuild of the list keeps it on
    padAllText(img, d);
  }
}
let lastEmail = '';
const T = window.__jrnTest = {sent: 0, replies: [], mailto: null, events: []};

// ---------- what a file is (only to draw the tray and the sent message) ----------
function kindOf(f) {
  const n = (f.name || '').toLowerCase(), t = (f.type || '').toLowerCase();
  if (/^video\//.test(t) || /\.(mp4|m4v|mov|webm)$/.test(n)) return 'video';
  if (t === 'application/pdf' || /\.pdf$/.test(n)) return 'pdf';
  if (t === 'application/dicom' || /\.(dcm|dicom)$/.test(n)) return 'dicom';
  if (/hei[cf]/.test(t) || /\.(heic|heif)$/.test(n)) return 'heic';
  if (/^image\/(jpeg|png|webp|gif|bmp|avif)$/.test(t)) return 'image';
  return 'file';
}
function media(kind, url, label) {
  if (kind === 'image' && url) { const i = new Image(); i.src = url; i.alt = label || ''; i.decoding = 'async'; i.draggable = false; return i; }
  if (kind === 'video' && url) { const v = document.createElement('video'); v.src = url + '#t=0.1'; v.muted = true; v.playsInline = true; v.preload = 'metadata'; v.setAttribute('playsinline', ''); v.setAttribute('aria-label', label || 'Video'); return v; }
  if (kind === 'pdf' && url) { const i = new Image(); i.src = url; i.alt = label || 'PDF'; i.decoding = 'async'; i.draggable = false; return i; }
  return el('div', 'c-tile', ic('i-file') + '<span>' + (kind === 'pdf' ? 'PDF' : kind === 'dicom' ? 'DICOM' : kind === 'heic' ? 'HEIC' : 'FILE') + '</span>');
}
function gridOf(list, cls) {   // list: [{kind, url, label}]
  const g = el('div', 'c-grid' + (list.length === 1 ? ' n1' : list.length % 2 ? ' odd' : '') + (cls ? ' ' + cls : ''));
  list.forEach(it => { const c = el('div', 'c-cell'); c.appendChild(media(it.kind, it.url, it.label)); if (it.kind === 'video') c.insertAdjacentHTML('beforeend', PLAY); if (it.badge) c.insertAdjacentHTML('beforeend', '<span style="position:absolute;left:8px;bottom:8px;background:rgba(10,10,10,0.82);color:#FAF5EA;font-size:11px;font-weight:700;padding:3px 8px;border-radius:999px;pointer-events:none;">' + esc(it.badge) + '</span>'); g.appendChild(c); });
  return g;
}

// ---------- the tray above the composer ----------
const trayEl = $('cTray'), trayIn = $('cTrayIn'), sendBtn = $('cSend'), pill = $('cPill'), fileIn = $('cFile');   // v21: the pill is a text field for Google Drive links
try { if (matchMedia('(pointer:fine)').matches) fileIn.removeAttribute('accept'); } catch {}   // computers: show every file (scanner exports often have no extension)
function addToTray(files) {
  const arr = [...(files || [])].filter(f => f && typeof f.size === 'number');
  if (!arr.length) return;
  try { window.jrnEv && jrnEv('upload'); } catch (e) {}   // analytics: anonymous count only
  for (const f of arr) { const kind = kindOf(f); tray.push({file: f, kind, url: (kind === 'image' || kind === 'video') ? mkUrl(f) : null}); }
  renderTray();
  requestAnimationFrame(() => { trayIn.scrollLeft = trayIn.scrollWidth; });
}
function removeFromTray(item) {
  const k = tray.indexOf(item); if (k < 0) return;
  tray.splice(k, 1); freeUrl(item.url); renderTray();
  const xs = trayIn.querySelectorAll('.c-x'); (xs[Math.min(k, xs.length - 1)] || pill).focus({preventScroll: true});
}
function renderTray() {
  trayIn.textContent = '';
  tray.forEach((it, i) => {
    const t = el('div', 'c-ti'); t.setAttribute('role', 'listitem'); t.title = it.file.name;
    const th = el('div', 'c-th'); th.appendChild(media(it.kind, it.url, it.file.name)); t.appendChild(th);
    const x = el('button', 'c-x', ic('i-close')); x.type = 'button'; x.setAttribute('aria-label', 'Remove ' + (it.file.name || 'scan ' + (i + 1)));
    x.onclick = () => removeFromTray(it); t.appendChild(x); trayIn.appendChild(t);
  });
  const n = tray.length;
  trayEl.hidden = !n; sendBtn.disabled = !n;
  pill.classList.toggle('ready', !!n);
  pill.placeholder = n ? n + ' ' + plural(n, 'scan') + ' ready · press send' : PLACEHOLDER;   // v21
  syncSend();
}
let driveBusy = false;
let PLACEHOLDER = 'Add scans or paste a link…';   // v23
// Competitive upgrade (staged): an optional ?from= link from a guide only tailors the empty composer placeholder to that use case.
// It adds no captions and never changes the "Black out all text" switch, which stays off unless the user turns it on.
const FROM_PLACEHOLDER = {
  dicom: 'Drop DICOM (.dcm) files here…',
  ultrasound: 'Drop ultrasound images here…',
  'baby-scan': 'Drop baby scan photos here…',
  'baby-video': 'Drop a baby scan video or MP4 here…',
  cine: 'Drop an ultrasound cine loop or MP4 here…',
  gdpr: 'Drop medical images or DICOM files here…',
  document: 'Drop a document or screenshot here…',
  compare: 'Drop scans, videos or DICOM files here…'
};
let fromPlaceholder = '';
try { const f = new URLSearchParams(location.search).get('from'); if (f && Object.prototype.hasOwnProperty.call(FROM_PLACEHOLDER, f)) fromPlaceholder = FROM_PLACEHOLDER[f]; } catch (e) {}
if (fromPlaceholder) PLACEHOLDER = fromPlaceholder;
function typed() { return (pill.value || '').trim(); }
function syncSend() { sendBtn.disabled = driveBusy || (!tray.length && !typed()); }
const pick = () => fileIn.click();
$('cAttach').onclick = pick;   // v21: tapping the field types or pastes; + picks files
fileIn.onchange = () => { addToTray(fileIn.files); fileIn.value = ''; };
sendBtn.onclick = () => send();
pill.addEventListener('input', syncSend);
pill.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!sendBtn.disabled) send(); } });

// ---------- the chat log ----------
function scrollEnd(smooth) { requestAnimationFrame(() => body.scrollTo({top: body.scrollHeight, behavior: smooth && !reduced.matches ? 'smooth' : 'auto'})); }
function sys(html) { const s = el('p', 'c-sys', html); logEl.appendChild(s); return s; }
let toastT = 0;
function toast(msg) { const t = $('cToast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }

// ---------- v21: Google Drive links pasted into the composer ----------
function botSay(text, note) {
  const row = el('div', 'c-row in'); row.dataset.msg = 'drive';
  const b = el('div', 'c-bub c-in'); b.appendChild(el('p', 'c-txt', esc(text))); if (note) b.appendChild(el('p', 'c-note', esc(note)));
  b.appendChild(el('div', 'c-meta', '<span>' + hhmm() + '</span>')); row.appendChild(b); logEl.appendChild(row); scrollEnd(true); return row;
}
function driveProgress() {
  const row = el('div', 'c-row in'); row.dataset.msg = 'drive-progress';
  const b = el('div', 'c-bub c-in'); const ty = el('div', 'c-typing', '<span class="c-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="c-tt">Opening link…</span>');
  b.appendChild(ty); row.appendChild(b); logEl.appendChild(row); scrollEnd(true);
  const tt = ty.querySelector('.c-tt');
  return {row, set(t) { if (tt.textContent !== t) { tt.textContent = t; scrollEnd(false); } }};
}
async function sendDrive(text) {
  const D = window.JRNDrive;
  const links = D ? D.findLinks(text) : [];
  pill.value = ''; syncSend();
  if (!links.length || links.every(l => l.kind === 'bad')) {
    if (tray.length && !D.looksLikeLink(text)) { send(); return; }   // typed a note while scans are waiting: just send the scans
    if (tray.length) { botSay(D.MSG.notdrive); send(); return; }
    botSay(D ? D.MSG.notdrive : 'Pasted links are not available right now.'); return;
  }
  driveBusy = true; syncSend(); sendBtn.classList.add('drive-busy');
  const onlyDrive = links.every(l => l.source === 'drive');
  const pr = driveProgress();
  const prog = {
    listing() { pr.set(onlyDrive ? 'Opening Google Drive…' : 'Opening link…'); },
    listed(n) { if (n) pr.set(onlyDrive ? 'Found ' + n + ' ' + plural(n, 'file') + ' in Google Drive…' : 'Found ' + n + ' ' + plural(n, 'image') + '…'); },
    downloading(done, total) { pr.set((onlyDrive ? 'Fetching ' + total + ' ' + plural(total, 'file') + ' from Google Drive…' : 'Fetching ' + total + ' ' + plural(total, 'image') + '…') + (total > 1 ? ' ' + done + ' of ' + total : '')); },
  };
  let res;
  try { res = await D.fetchLinks(links, prog); }
  catch (e) { pr.row.remove(); botSay(e && e.code ? e.message : (D.MSG.network)); driveBusy = false; sendBtn.classList.remove('drive-busy'); syncSend(); T.events.push('drive-' + (e && e.code || 'error')); return; }
  pr.row.remove();
  driveBusy = false; sendBtn.classList.remove('drive-busy');
  T.events.push('drive-fetched-' + res.files.length);
  try { window.jrnEv && jrnEv('link_paste'); } catch (e) {}   // analytics: anonymous count only
  if (res.failed.length) botSay(res.failed.length + ' ' + plural(res.failed.length, onlyDrive ? 'file' : 'image') + (onlyDrive ? ' from Google Drive' : '') + " couldn't be downloaded and " + (res.failed.length === 1 ? 'was' : 'were') + ' skipped.');
  addToTray(res.files);            // exactly like picked or dropped files (scans already waiting in the tray go too)
  const had = tray.length; send();  // and sent the same way, so the "Black out all text" switch applies
  if (!had) syncSend();
}

function send() {
  if (driveBusy) return;
  if (typed()) return sendDrive(typed());   // v21: a Google Drive link in the field
  if (!tray.length) return;
  const items = tray.splice(0); renderTray();
  const m = {id: ++seq, items, files: items.map(i => i.file), allText: allTextOn()};   // v20: the switch as it is when send is pressed
  const row = el('div', 'c-row out'); row.dataset.msg = 'sent';
  const b = el('div', 'c-bub c-out');
  b.appendChild(gridOf(items.map(i => ({kind: i.kind, url: i.url, label: i.file.name}))));
  b.appendChild(el('p', 'c-txt', esc(items.length + ' ' + plural(items.length, 'scan'))));
  const meta = el('div', 'c-meta', '<span>' + hhmm() + '</span><span class="c-st" aria-label="Waiting">' + ic('i-clock') + '</span>');
  b.appendChild(meta); row.appendChild(b); logEl.appendChild(row); m.row = row; m.st = meta.querySelector('.c-st');
  T.sent++; scrollEnd(true);
  chain = chain.then(() => run(m)).catch(e => { console.error(e); });
}

function typingRow(onCancel) {
  const row = el('div', 'c-row in'); row.dataset.msg = 'typing';
  const b = el('div', 'c-bub c-in'); const ty = el('div', 'c-typing', '<span class="c-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="c-tt">Removing names…</span>');
  if (typeof onCancel === 'function') {
    const cb = el('button', 'jrn-pro-act', 'Cancel'); cb.type = 'button'; cb.style.marginLeft = '8px';
    cb.onclick = () => { cb.disabled = true; cb.textContent = 'Cancelling…'; onCancel(); };
    ty.appendChild(cb);
  }
  b.appendChild(ty); row.appendChild(b); logEl.appendChild(row); scrollEnd(true);
  const tt = ty.querySelector('.c-tt');
  return {row, set(t) { if (tt.textContent !== t) tt.textContent = t; }};
}
const errTexts = () => { const d = document.createElement('div'); d.innerHTML = A.loadErrors || ''; return [...d.querySelectorAll('.alert')].map(a => a.textContent.trim()).filter(Boolean); };
function syncBlank() { const a = $('blankClinic'), s = $('blankSono'); if (a) a.checked = !!A.state.redact.clinic; if (s) s.checked = !!A.state.redact.sonographer; }
['blankClinic', 'blankSono'].forEach(id => { const c = $(id); if (c) c.addEventListener('change', () => setTimeout(() => { redact = {...A.state.redact}; }, 0)); });

async function run(m) {
  busy++;
  try {
    m.st.innerHTML = ic('i-tick'); m.st.setAttribute('aria-label', 'Sent');
    const bp = window.JRNPro && window.JRNPro.createBatchProgress ? window.JRNPro.createBatchProgress() : { aborted: false, abort(){ this.aborted = true; }, etaText(){ return ''; } };
    const ty = typingRow(() => bp.abort());
    while (shareInflight) await sleep(150);          // never cancel a link that is still uploading
    if (latest) setEditable(latest, false);
    A.resetApp(); A.state.redact = {...redact}; syncBlank();
    const validFiles = [];
    const pdfErrors = [];
    if (window.JRNPro && typeof window.JRNPro.validateFileMagic === 'function') {
      for (const f of m.files) {
        const v = await window.JRNPro.validateFileMagic(f);
        if (v.ok) validFiles.push(f);
        else pdfErrors.push(v.reason);
      }
    } else {
      validFiles.push(...m.files);
    }
    const P = window.JRNPdf;
    const pdfInputs = P ? validFiles.filter(f => P.isPdfFile(f)) : [];
    const mediaInputs = P ? validFiles.filter(f => !P.isPdfFile(f)) : validFiles;
    const pdfSessions = [];
    let imgs = [];
    let errs = [];
    let outFiles = [];
    let outSig = '';

    if (mediaInputs.length) {
      await A.addFiles(mediaInputs);
      const idle = A.state.images.filter(i => i.ocr === 'idle'); if (idle.length) A.queueOcr(idle);
      const n = A.state.images.length;
      for (;;) {
        const curImgs = A.state.images, left = curImgs.filter(i => i.ocr === 'queued' || i.ocr === 'running');
        if (bp.aborted || (!left.length && !A.state.pending.length)) break;
        const done = curImgs.length - left.length, r = curImgs.find(i => i.ocr === 'running');
        ty.set(n > 1 ? 'Removing names… ' + Math.min(n, done + 1) + ' of ' + n : 'Removing names…' + (r && r.progress > 0.02 ? ' ' + Math.round(r.progress * 100) + '%' : ''));
        await sleep(200);
      }
      if (bp.aborted && A.cancelOcr) A.cancelOcr();
      errs = errTexts();
      imgs = A.state.images.slice();
      const canExp = im => (A.canExportImage ? A.canExportImage(im) : (im.ocr === 'done' && !im.ocrFailed));
      const exportableImgs = imgs.filter(canExp);
      if (exportableImgs.length && m.allText) { applyAllText(exportableImgs); if (window.JRNAllText) await JRNAllText.sweepAll(exportableImgs); }   // v20
      if (exportableImgs.length) {
        ty.set(exportableImgs.some(i => i.kind === 'VIDEO') ? 'Making the clean copies…' : 'Almost done…');
        const rawOut = await A.makeOutputs({set textContent(v) { ty.set(String(v)); }, get textContent() { return ''; }}, 'Making the clean copy');
        if (rawOut && rawOut.files && rawOut.files.length) {
          outSig = rawOut.sig;
          outFiles = rawOut.files.slice();
        }
      }
    }

    for (let pi = 0; pi < pdfInputs.length; pi++) {
      const pf = pdfInputs[pi];
      try {
        const res = await P.processPdf(pf, {
          allText: m.allText,
          onProgress: txt => ty.set(pdfInputs.length > 1 ? 'PDF ' + (pi + 1) + ' of ' + pdfInputs.length + ': ' + txt : txt)
        });
        const fileIdx = outFiles.length;
        outFiles.push(res.file);
        pdfSessions.push({ fileIdx, session: res.session });
      } catch (perr) {
        pdfErrors.push((pf.name ? pf.name + ': ' : '') + (perr && perr.message || 'Could not process PDF.'));
      }
    }

    const allErrs = [...errs, ...pdfErrors];
    const out = outFiles.length ? { sig: outSig || ('pdf-' + Date.now()), files: outFiles, pdfSessions, origFiles: validFiles } : null;
    await deleteSent(m);
    ty.row.remove();
    if (out && out.files && out.files.length) { try { window.jrnEv && jrnEv('clean'); } catch (e) {} }   // analytics: anonymous count only
    failedBatchAllText = !out && !!m.allText;
    reply(out, imgs, allErrs, m.allText, bp.aborted);
  } catch (e) {
    console.error(e);
    logEl.querySelectorAll('[data-msg="typing"]').forEach(r => r.remove());
    if (m.row.isConnected) await deleteSent(m);
    const row = el('div', 'c-row in'); const b = el('div', 'c-bub c-in');
    b.appendChild(el('p', 'c-txt', 'Sorry, something went wrong: ' + esc(e && e.message || e) + '. Please send the scans again.'));
    b.appendChild(el('div', 'c-meta', '<span>' + hhmm() + '</span>')); row.appendChild(b); logEl.appendChild(row); scrollEnd(true);
  } finally { busy--; }
}

async function deleteSent(m) {
  const row = m.row; if (!row || !row.isConnected) return;
  row.style.height = row.offsetHeight + 'px'; void row.offsetHeight;
  row.classList.add('gone');
  await sleep(reduced.matches ? 30 : 520);
  row.remove();
  m.items.forEach(i => freeUrl(i.url)); const k = m.items.length; m.items.length = 0; m.files = null; m.row = null;   // the originals are gone from the page
  sys(ic('i-trash') + '<span>' + k + ' ' + plural(k, 'original') + ' deleted</span>').dataset.msg = 'deleted';
  T.events.push('deleted');
}

// ---------- the reply ----------
function summary(r) {
  const n = r.files.length, nv = r.files.filter(f => /^video\//.test(f.type)).length, np = r.files.filter(f => f.type === 'application/pdf').length;
  if (np === n) {
    const pages = (r.pdfSessions || []).reduce((a, s) => a + s.session.pages.length, 0);
    const reds = (r.pdfSessions || []).reduce((a, s) => a + (s.session.redactedCount || 0), 0);
    if (r.allText) return n + ' ' + plural(n, 'PDF') + ' flattened & cleaned (' + pages + ' ' + plural(pages, 'page') + '). All text and metadata are irreversibly removed. Review before sharing.';
    return n + ' ' + plural(n, 'PDF') + ' cleaned (' + pages + ' ' + plural(pages, 'page') + ', ' + reds + ' ' + plural(reds, 'redaction') + '). Hidden text & metadata wiped; clinical measurements kept. Tap to review or draw boxes.';
  }
  const what = nv === n ? plural(n, 'video') : (nv || np) ? plural(n, 'file') : plural(n, 'scan');
  if (r.allText) return n + ' ' + what + ' cleaned. All text is blacked out, including labels and measurements. Check ' + (n === 1 ? 'it' : 'each one') + ' before you share.';   // v20
  if (r.allZeroCovered) return 'No names, IDs or dates were detected on ' + (n === 1 ? 'this ' + what : 'these ' + what) + '. Check carefully and tap Edit to cover anything by hand.';
  return n + ' ' + what + ' cleaned. Names, IDs and dates are covered; measurements stay. Check ' + (n === 1 ? 'it' : 'each one') + ' before you share.';
}
function reply(out, imgs, errs, allT, cancelled) {
  const row = el('div', 'c-row in'); row.dataset.msg = 'reply';
  const b = el('div', 'c-bub c-in'); row.appendChild(b);
  const canExp = im => (A.canExportImage ? A.canExportImage(im) : (im.ocr === 'done' && !im.ocrFailed));
  const hardFailed = imgs.map((im, i) => (!canExp(im) && (im.ocr === 'failed' || im.ocrFailed)) ? i + 1 : 0).filter(Boolean);
  const unfinished = imgs.map((im, i) => (!canExp(im) && im.ocr !== 'failed' && !im.ocrFailed) ? i + 1 : 0).filter(Boolean);
  const skippedCount = hardFailed.length + unfinished.length;
  const zeroCovered = imgs.map((im, i) => (canExp(im) && im.ocr === 'done' && !im.ocrFailed && !im.dets.some(d => d.on)) ? i + 1 : 0).filter(Boolean);
  if (!out || !out.files.length) {
    const msg = cancelled && unfinished.length && !hardFailed.length
      ? 'Cancelled before cleaning finished, so no files were returned. Send them again, or tap Edit to cover names by hand.'
      : hardFailed.length
        ? "I couldn't finish reading text on " + (hardFailed.length === 1 ? 'that scan' : 'those scans') + ', so nothing was returned as cleaned. Refresh the page and try again, or tap Edit to cover names by hand.'
        : (errs.length ? "I couldn't open " + (errs.length === 1 ? 'that file' : 'those files') + '.' : 'Nothing to clean.');
    b.appendChild(el('p', 'c-txt', esc(msg)));
    errs.forEach(e => b.appendChild(el('p', 'c-note', esc(e))));
    const meta = el('div', 'c-meta');
    if ((hardFailed.length || unfinished.length) && imgs.length) {
      const edBtn = el('button', 'c-edit', ic('i-pencil') + '<span>Edit</span>'); edBtn.type = 'button'; edBtn.onclick = () => openEditor(0);
      meta.appendChild(edBtn);
    }
    meta.appendChild(el('span', '', hhmm())); b.appendChild(meta);
    logEl.appendChild(row); scrollEnd(true); return;
  }
  const allZeroCovered = imgs.length > 0 && !(out.pdfSessions && out.pdfSessions.length) && zeroCovered.length === imgs.length - skippedCount && zeroCovered.length > 0;
  const r = {row, bub: b, files: out.files, origFiles: out.origFiles || [], pdfSessions: out.pdfSessions || [], pdfs: out.pdfSessions || [], sig: out.sig, urls: [], editable: true, link: null, busy: false, allText: !!allT, allZeroCovered};
  r.grid = el('div'); b.appendChild(r.grid);
  r.txt = el('p', 'c-txt'); b.appendChild(r.txt);
  if (hardFailed.length) b.appendChild(el('p', 'c-note', esc("I couldn't finish reading text on " + (hardFailed.length === 1 ? 'scan ' + hardFailed[0] : 'scans ' + hardFailed.join(', ')) + ', so ' + (hardFailed.length === 1 ? 'it was' : 'they were') + ' left out instead of returned unredacted. Tap Edit to cover them by hand.')));
  if (unfinished.length) b.appendChild(el('p', 'c-note', esc((cancelled ? 'Cancelled before finishing ' : "Couldn't finish ") + (unfinished.length === 1 ? 'scan ' + unfinished[0] : 'scans ' + unfinished.join(', ')) + ', so ' + (unfinished.length === 1 ? 'it was' : 'they were') + ' left out instead of returned unredacted. Tap Edit to cover them by hand.')));
  if (zeroCovered.length && !allZeroCovered) b.appendChild(el('p', 'c-note', esc("No names, IDs or dates were detected on " + (zeroCovered.length === 1 ? 'scan ' + zeroCovered[0] : 'scans ' + zeroCovered.join(', ')) + '. Check carefully or tap Edit to cover anything by hand.')));
  errs.forEach(e => b.appendChild(el('p', 'c-note', esc(e))));
  const meta = el('div', 'c-meta');
  r.edit = el('button', 'c-edit', ic('i-pencil') + '<span>Edit</span>'); r.edit.type = 'button'; r.edit.setAttribute('aria-label', 'Edit these scans');
  r.edit.onclick = () => { if (r.pdfSessions && r.pdfSessions.length && !imgs.length) openPdfReview(r, r.pdfSessions[0]); else openEditor(0); };
  meta.appendChild(r.edit); meta.appendChild(el('span', '', hhmm())); b.appendChild(meta);
  const acts = el('div', 'c-acts');
  r.dl = el('button', 'c-btn pri', ic('i-save') + '<span>Download all</span>'); r.dl.type = 'button'; r.dl.dataset.act = 'download';
  r.em = el('button', 'c-btn', ic('i-mail') + '<span>Email</span>'); r.em.type = 'button'; r.em.dataset.act = 'email';
  r.cp = el('button', 'c-btn', ic('i-link') + '<span>Copy link</span>'); r.cp.type = 'button'; r.cp.dataset.act = 'link';
  r.dl.onclick = () => downloadAll(r); r.em.onclick = () => openEmail(r); r.cp.onclick = () => copyLink(r);
  acts.append(r.dl, r.em, r.cp); row.appendChild(acts);
  if (window.JRNPro) {
    const proBar = el('div', 'jrn-pro-acts'); proBar.dataset.proBar = '1';
    const hasImgs = r.files.some(f => /^image\//.test(f.type));
    const mkProBtn = (label, act, fn) => {
      const btn = el('button', 'jrn-pro-act', esc(label)); btn.type = 'button'; btn.dataset.proAct = act;
      btn.onclick = async () => {
        btn.disabled = true; const prev = btn.textContent; btn.textContent = 'Working…';
        try { await fn(); } catch (err) { toast((err && err.message) || 'Action failed'); }
        finally { btn.disabled = false; btn.textContent = prev; }
      };
      return btn;
    };
    proBar.appendChild(mkProBtn('ZIP + Audit', 'zip', async () => { await window.JRNPro.downloadBatchZip(r); toast('Batch ZIP downloaded'); }));
    proBar.appendChild(mkProBtn('Audit Cert PDF', 'audit', async () => { const c = await window.JRNPro.generateAuditCertificatePdf(r); window.JRNPro.triggerDownload(c.blob, c.filename); window.JRNPro.recordHistory('Audit Certificate PDF', c.filename, c.blob.size); toast('Audit Certificate PDF downloaded'); }));
    if (hasImgs) {
      proBar.appendChild(mkProBtn('Case Sheet PDF', 'casesheet', async () => { const csPdf = await window.JRNPro.buildCaseSheetPdf(r); window.JRNPro.triggerDownload(csPdf.blob, csPdf.filename); toast('A4 Case Sheet PDF downloaded'); }));
      proBar.appendChild(mkProBtn('Before / After', 'compare', async () => {
        const imgIdx = r.files.findIndex(f => /^image\//.test(f.type));
        const afterUrl = r.urls[imgIdx] || mkUrl(r.files[imgIdx]);
        const origF = (A.state.images[imgIdx] && A.state.images[imgIdx].file) || r.origFiles[imgIdx];
        const beforeUrl = origF ? mkUrl(origF) : afterUrl;
        window.JRNPro.openCompareModal(beforeUrl, afterUrl, r.files[imgIdx].name);
      }));
    }
    proBar.appendChild(mkProBtn('Metadata Proof', 'meta', async () => {
      const origF = (A.state.images[0] && A.state.images[0].file) || r.origFiles[0] || null;
      await window.JRNPro.openMetadataProofModal(origF, r.files[0]);
    }));
    const cleanPdfs = r.files.filter(f => f && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '')));
    const cleanImgs = r.files.filter(f => f && /^image\//.test(f.type || ''));
    if (window.JRNPower && cleanPdfs.length >= 1) {
      const vBtn = mkProBtn('Verify 0-Text PDF', 'verify-pdf', async () => {
        const res = await window.JRNPower.verifyZeroTextPdf(cleanPdfs[0]);
        if (res.ok) {
          vBtn.classList.add('verified');
          vBtn.dataset.verifiedText = '0';
          toast('Verified: 0 selectable text chars across ' + res.pageCount + ' page(s)');
        } else {
          toast('Warning: ' + res.totalChars + ' text chars detected');
        }
      });
      proBar.appendChild(vBtn);
    }
    if (window.JRNPower && cleanPdfs.length >= 2) {
      proBar.appendChild(mkProBtn('Merge PDFs', 'merge-pdfs', async () => {
        const m = await window.JRNPower.mergeCleanPdfs(cleanPdfs);
        window.JRNPro.triggerDownload(m.blob, m.filename);
        toast('Merged ' + m.sourceCount + ' PDFs (' + m.pageCount + ' pages)');
      }));
    }
    if (window.JRNPower && cleanImgs.length >= 2) {
      proBar.appendChild(mkProBtn('Clone Mask to All', 'clone-mask', async () => {
        const res = window.JRNPower.cloneMaskToBatch();
        toast(res.ok ? ('Applied ' + res.sourceBoxes + ' box(es) to ' + res.updatedImages + ' image(s)') : (res.reason || 'Nothing to clone'));
      }));
    }
    if (r.origFiles && r.origFiles.length) {
      proBar.appendChild(mkProBtn('Re-run', 'rerun', async () => { addToTray(r.origFiles); send(); }));
    }
    b.appendChild(proBar);
  }
  r.linkLine = el('p', 'c-linkline'); r.linkLine.hidden = true; row.appendChild(r.linkLine);
  renderReply(r);
  logEl.appendChild(row); latest = r; T.replies.push(r); scrollEnd(true);
}
function renderReply(r) {
  r.urls.forEach(freeUrl); r.gateSeq = (r.gateSeq || 0) + 1;
  const G = window.JRNGate, lk = !!(G && G.locked(r));   // v25: batches of 2+ stay blurred until this browser has verified its email
  const pdfMap = new Map((r.pdfSessions || []).map(p => [p.fileIdx, p]));
  r.urls = lk ? [] : r.files.map((f, i) => {
    const ps = pdfMap.get(i);
    if (ps && ps.session && ps.session.thumbBlob) return mkUrl(ps.session.thumbBlob);
    return mkUrl(f);
  });   // locked: no full-res blob URL is created or put in the page
  const list = r.files.map((f, i) => {
    const ps = pdfMap.get(i);
    if (ps) return {kind: 'pdf', url: lk ? null : r.urls[i], label: f.name, badge: 'PDF · ' + ps.session.pages.length + ' ' + plural(ps.session.pages.length, 'page')};
    return {kind: /^video\//.test(f.type) ? 'video' : 'image', url: lk ? null : r.urls[i], label: 'Clean copy ' + (i + 1)};
  });
  const g = gridOf(list); g.classList.add('c-clean');
  if (lk) {
    g.classList.add('jg-locked'); const seq = r.gateSeq;
    [...g.children].forEach((c, i) => { c.querySelector('.c-play')?.remove(); G.preview(r.files[i]).then(cv => { if (seq === r.gateSeq && c.isConnected) c.prepend(cv); }); });
  }
  [...g.children].forEach((c, i) => { c.setAttribute('role', 'button'); c.tabIndex = 0; c.setAttribute('aria-label', lk ? 'Clean copy ' + (i + 1) + ' of ' + list.length + ', locked until you verify your email' : 'Open clean copy ' + (i + 1) + ' of ' + list.length);
    c.onclick = () => { const ps = pdfMap.get(i); const go = () => ps ? openPdfReview(r, ps) : openViewer(r, i); return lk ? G.require(r, go) : go(); }; c.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); c.onclick(); } }; });
  r.grid.replaceWith(g); r.grid = g;
  r.txt.textContent = summary(r);
  const allPdfs = r.files.every(f => f.type === 'application/pdf');
  r.dl.querySelector('span').textContent = r.files.length === 1 ? (allPdfs ? 'Download clean PDF' : 'Download') : 'Download all';
  if (allPdfs) { r.em.hidden = true; r.cp.hidden = true; if (r.edit) r.edit.querySelector('span').textContent = 'Review & redact'; }
  setEditable(r, r.editable);
  const acts = r.dl.parentElement; if (acts) acts.classList.toggle('jg-acts-locked', lk);
  if (lk) G.hold(r, () => renderReply(r)); else if (r.link) showLinkLine(r);
}
function setEditable(r, on) { r.editable = !!on; if (r.edit) r.edit.hidden = !on; }
function openPdfReview(r, ps) {
  if (!window.JRNPdf || !ps || !ps.session) return;
  window.JRNPdf.openReview(ps.session, rebuilt => {
    r.files[ps.fileIdx] = rebuilt.file;
    renderReply(r);
    toast('Clean PDF updated');
  });
}

// ---------- Download all: one zip (or the file itself when there is one) ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
async function makeZip(files) {   // stored (no compression: JPEG, MP4 and GIF are already compressed)
  if (!files || !files.length) throw new Error('No files to zip.');
  const enc = new TextEncoder(), parts = [], cen = [], used = new Set(), d = new Date();
  const dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF, dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF;
  let off = 0, cenSize = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i]; let name = (f.name || 'scan-' + (i + 1) + '.jpg').replace(/[\\/:*?"<>|]/g, '_');
    if (used.has(name)) { const k = name.lastIndexOf('.'); name = (k > 0 ? name.slice(0, k) : name) + '-' + (i + 1) + (k > 0 ? name.slice(k) : ''); }
    used.add(name);
    const data = new Uint8Array(await f.arrayBuffer()), nb = enc.encode(name), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, dt, true); h.setUint16(12, dd, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nb.length, true); h.setUint16(28, 0, true);
    parts.push(h, nb, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, dt, true); c.setUint16(14, dd, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nb.length, true); c.setUint32(42, off, true);
    cen.push(c, nb); cenSize += 46 + nb.length; off += 30 + nb.length + data.length;
  }
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cenSize, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...cen, e], {type: 'application/zip'});
}
function saveBlob(blob, name) {
  const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
}
function btnState(btn, text, cls, ms, back) {
  const s = btn.querySelector('span'); s.textContent = text; btn.classList.toggle('ok', cls === 'ok');
  clearTimeout(btn._t); if (ms) btn._t = setTimeout(() => { s.textContent = back; btn.classList.remove('ok'); }, ms);
}
async function downloadAll(r) {
  if (window.JRNGate && JRNGate.locked(r)) return void JRNGate.require(r, () => downloadAll(r));   // v25
  if (r.dlBusy || !r.files.length) return; r.dlBusy = true;
  try { window.jrnEv && jrnEv('download'); } catch (e) {}   // analytics: anonymous count only
  const idle = r.files.length === 1 ? 'Download' : 'Download all';
  try {
    if (r.files.length === 1) saveBlob(r.files[0], r.files[0].name);
    else { btnState(r.dl, 'Zipping…'); const z = await makeZip(r.files); T.lastZip = z; saveBlob(z, 'anonymised-scans-' + new Date().toISOString().slice(0, 10) + '.zip'); }
    btnState(r.dl, 'Downloaded', 'ok', 2200, idle);
  } catch (e) { console.error(e); btnState(r.dl, idle); toast("Couldn't save the files. Try again."); }
  finally { r.dlBusy = false; }
}

// ---------- links (Copy link and Email both use the 24-hour share link) ----------
const shareErr = () => { const m = document.querySelector('.jrn-share .jrn-share-msg'); return m ? m.textContent.trim() : ''; };
async function linkFor(r, arm) {
  if (!window.JRNShare) { if (arm) arm.cancel(); throw new Error('Links need a connection. The files are still on your device.'); }
  shareInflight++;
  try {
    const res = await JRNShare.request(r.files, {anonymised: true, copy: arm || undefined});
    if (!res || !res.url) throw new Error(shareErr() || "Couldn't make the link. Check your connection and try again.");
    r.link = res; showLinkLine(r); return res;
  } finally { shareInflight--; }
}
function inText(iso) { const ms = Date.parse(iso) - Date.now(); if (!(ms > 0)) return 'soon'; const h = Math.round(ms / 3600000); return h >= 23 ? 'in 24 hours' : h >= 1 ? 'in ' + h + ' ' + plural(h, 'hour') : 'in under an hour'; }
function showLinkLine(r) {
  if (!r.link || (window.JRNGate && JRNGate.locked(r))) { r.linkLine.hidden = true; return; }
  r.linkLine.innerHTML = '<a href="' + esc(r.link.url) + '" target="_blank" rel="noopener">' + esc(r.link.url.replace(/^https?:\/\//, '')) + '</a> · expires ' + inText(r.link.expiresAt);
  r.linkLine.hidden = false;
}
async function copyLink(r) {
  if (window.JRNGate && JRNGate.locked(r)) return void JRNGate.require(r, () => copyLink(r));   // v25
  if (r.busy) return;
  const arm = window.JRNShare && JRNShare.armCopy ? JRNShare.armCopy() : null;   // the clipboard write must start inside the tap (Safari)
  r.busy = true; r.cp.disabled = true; btnState(r.cp, 'Making link…');
  try {
    const res = await linkFor(r, arm);
    btnState(r.cp, res.copied ? 'Link copied' : 'Link ready', 'ok', 2800, 'Copy link');
    toast(res.copied ? 'Link copied. It expires in 24 hours.' : 'Link ready. Copy it from under the buttons.');
  } catch (e) { btnState(r.cp, 'Copy link'); toast(e.message || String(e)); }
  finally { r.busy = false; r.cp.disabled = false; }
}

// ---------- Email: ask for the address, make the link, open the email app with it ----------
const sheet = $('cEmail'), toIn = $('cEmailTo'), eErr = $('cEmailErr'), eGo = $('cEmailGo'), eDone = $('cEmailDone'), eBtns = $('cEmailBtns'), eOpen = $('cEmailOpen'), eP = $('cEmailP');
const EP0 = eP.textContent;
let emailFor = null;
const EMAIL_RE = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
function openEmail(r) {
  if (window.JRNGate && JRNGate.locked(r)) return void JRNGate.require(r, () => openEmail(r));   // v25
  emailFor = r; eErr.hidden = true; eDone.hidden = true; eBtns.hidden = false; eGo.disabled = false; eGo.textContent = 'Send'; eP.textContent = EP0;
  toIn.value = lastEmail; toIn.disabled = false;
  if (sheet.showModal) sheet.showModal(); else sheet.setAttribute('open', '');
  setTimeout(() => toIn.focus(), 30);
}
function mailtoFor(addr, r, res) {
  const n = r.files.length;
  const subject = n === 1 ? 'Anonymised scan' : 'Anonymised scans';
  const text = 'Hello,\n\nHere ' + (n === 1 ? 'is the anonymised scan' : 'are the ' + n + ' anonymised scans') + '. Names, IDs and dates were removed with JustRemoveNames (justremovenames.com).\n\n' +
    'View or download: ' + res.url + '\n\nThe link and the files are deleted automatically after 24 hours.\n';
  return 'mailto:' + addr + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(text);
}
$('cEmailForm').addEventListener('submit', async e => {
  e.preventDefault();
  const r = emailFor, addr = toIn.value.trim();
  if (!r) return;
  if (!EMAIL_RE.test(addr)) { eErr.textContent = 'Enter an email address, like name@example.com.'; eErr.hidden = false; toIn.focus(); return; }
  eErr.hidden = true; lastEmail = addr; eGo.disabled = true; eGo.textContent = 'Making link…'; toIn.disabled = true;
  try {
    const res = await linkFor(r, null);
    const href = mailtoFor(addr, r, res); T.mailto = href; eOpen.href = href;
    eP.textContent = 'Your email app is opening with the link to the clean copies, ready to send to ' + addr + '. If it doesn’t open, tap Open email.';
    eBtns.hidden = true; eDone.hidden = false;
    if (!window.__jrnNoMailto) { const a = document.createElement('a'); a.href = href; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
  } catch (err) { eErr.textContent = err.message || String(err); eErr.hidden = false; eGo.disabled = false; eGo.textContent = 'Send'; toIn.disabled = false; }
});
$('cEmailCancel').onclick = () => sheet.close();
eOpen.addEventListener('click', () => setTimeout(() => sheet.close(), 300));
$('cEmailCopy').onclick = async () => { const r = emailFor; if (!r || !r.link) return; let ok = false; try { await navigator.clipboard.writeText(r.link.url); ok = true; } catch {} toast(ok ? 'Link copied' : r.link.url); };
sheet.addEventListener('click', e => { if (e.target === sheet) { const b = sheet.getBoundingClientRect(); if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) sheet.close(); } });

// ---------- viewer ----------
const viewer = $('cViewer'), vStage = $('cVStage');
let vr = null, vi = 0;
function openViewer(r, i) { if (window.JRNGate && JRNGate.locked(r)) return void JRNGate.require(r, () => openViewer(r, i)); vr = r; vi = i; showV(); if (viewer.showModal) viewer.showModal(); else viewer.setAttribute('open', ''); }
function showV() {
  const f = vr.files[vi], u = vr.urls[vi]; vStage.textContent = '';
  if (/^video\//.test(f.type)) { const v = document.createElement('video'); v.src = u; v.controls = true; v.playsInline = true; v.setAttribute('playsinline', ''); vStage.appendChild(v); }
  else { const im = new Image(); im.src = u; im.alt = 'Clean copy ' + (vi + 1); vStage.appendChild(im); }
  $('cVN').textContent = vr.files.length > 1 ? (vi + 1) + ' of ' + vr.files.length : 'Clean copy';
  $('cVPrev').hidden = vi <= 0; $('cVNext').hidden = vi >= vr.files.length - 1; $('cVEdit').hidden = !vr.editable;
}
$('cVClose').onclick = () => viewer.close();
$('cVPrev').onclick = () => { if (vi > 0) { vi--; showV(); } };
$('cVNext').onclick = () => { if (vr && vi < vr.files.length - 1) { vi++; showV(); } };
$('cVEdit').onclick = () => { const i = vi; viewer.close(); openEditor(i); };
viewer.addEventListener('close', () => { vStage.textContent = ''; });
viewer.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') $('cVPrev').click(); if (e.key === 'ArrowRight') $('cVNext').click(); });

// ---------- the editor sheet (v16 editor and every setting) ----------
let edOpener = null;
const editorOpen = () => ED.classList.contains('open');
function openEditor(idx) {
  if (window.JRNGate && latest && JRNGate.locked(latest)) return void JRNGate.require(latest, () => openEditor(idx));   // v25: the editor shows the clean copies
  edOpener = document.activeElement;
  const has = A.state.images.length > 0;
  ED.classList.toggle('ed-noimg', !document.body.classList.contains('has-images'));
  $('edHint').textContent = busy ? 'Still cleaning your last scans. Settings apply to them when they finish.' : has ? 'Changes update the reply when you tap Done.' : 'Settings apply to the next scans you send.';
  ED.inert = false; ED.setAttribute('aria-hidden', 'false'); ED.classList.add('open'); chatEl.inert = true;
  document.documentElement.classList.add('ed-open');
  if (has && idx != null && idx >= 0 && idx < A.state.images.length && A.state.sel !== idx) { const fr = document.querySelector('#thumbsIn .thumb:nth-child(' + (idx + 1) + ') .fr'); if (fr) fr.click(); }
  $('edScroll').scrollTop = 0;
  setTimeout(() => window.dispatchEvent(new Event('resize')), 40);   // the engine refits the image to the now-visible stage
  setTimeout(() => $('edDone').focus({preventScroll: true}), 60);
  T.events.push('editor-open');
}
async function closeEditor() {
  if (!editorOpen()) return;
  ED.classList.remove('open'); ED.inert = true; ED.setAttribute('aria-hidden', 'true'); chatEl.inert = false;
  document.documentElement.classList.remove('ed-open');
  redact = {...A.state.redact};
  try { if (edOpener && edOpener.isConnected) edOpener.focus({preventScroll: true}); } catch {}
  // A reply that is no longer editable belongs to an earlier batch (a later batch replaced the scans and returned nothing),
  // so it is not the reply for the scans now in the editor.
  const r = latest && latest.editable ? latest : null;
  const batchAllText = r ? !!r.allText : !!failedBatchAllText;   // an all-text batch that returned nothing still gets all text blacked out
  if (batchAllText && !busy && A.state.images.length) applyAllText(A.state.images); if (window.JRNAllText) A.state.images.forEach(i => { for (const d of i.dets) if (d.src === 'alltext') d.on = true; });   // v20: edits in the editor never uncover text of an all-text batch
  const curSig = A.layoutSig() + '|ex:' + A.state.images.map(im => (A.canExportImage ? A.canExportImage(im) : (im.ocr === 'done' && !im.ocrFailed)) ? '1' : '0').join('');
  if (!busy && r && A.state.images.length && curSig !== r.sig) await regen(r);
  else if (!busy && !r && A.state.images.length && A.state.images.some(im => A.canExportImage && A.canExportImage(im))) {
    const out = await A.makeOutputs({set textContent(v) {}, get textContent() { return ''; }}, 'Making the clean copy');
    if (out && out.files && out.files.length) reply({sig: out.sig, files: out.files, pdfSessions: [], origFiles: []}, A.state.images.slice(), [], batchAllText, false);
  }
}
async function regen(r) {
  const cover = el('div', 'c-busy', 'Updating…'); r.bub.appendChild(cover);
  try {
    const out = await A.makeOutputs({set textContent(v) { cover.textContent = String(v); }, get textContent() { return ''; }}, 'Updating');
    r.files = out.files; r.sig = out.sig; r.link = null; showLinkLine(r);
    renderReply(r); toast('Updated'); T.events.push('regen');
  } catch (e) { console.error(e); toast("Couldn't update the clean copies: " + (e.message || e)); }
  finally { cover.remove(); }
}
$('cTune').onclick = () => openEditor(A.state.sel);
$('edDone').onclick = closeEditor; $('edBack').onclick = closeEditor;
document.addEventListener('keydown', e => { if (e.key === 'Escape' && editorOpen() && !document.querySelector('dialog[open]')) closeEditor(); });

// ---------- menu ----------
const menu = $('cMenu'), menuBtn = $('cMenuBtn');
function setMenu(on) { menu.hidden = !on; menuBtn.setAttribute('aria-expanded', on ? 'true' : 'false'); if (on) { const f = menu.querySelector('a,button'); if (f) f.focus({preventScroll: true}); } }
menuBtn.onclick = e => { e.stopPropagation(); setMenu(menu.hidden); };
menu.addEventListener('click', e => { if (e.target.closest('a,button')) setMenu(false); });
document.addEventListener('click', e => { if (!menu.hidden && !e.target.closest('.c-menuwrap')) setMenu(false); });
menu.addEventListener('keydown', e => { if (e.key === 'Escape') { setMenu(false); menuBtn.focus(); } });
$('cClear').onclick = () => clearChat();
function clearChat() {
  tray.splice(0).forEach(i => freeUrl(i.url)); renderTray();
  [...live].forEach(freeUrl); logEl.textContent = ''; latest = null;
  if (!busy) A.resetApp();
  toast('Chat cleared');
}

// ---------- drag and drop, paste, Enter (the chat takes them while the editor is closed) ----------
const hasFiles = dt => !!dt && [...(dt.types || [])].includes('Files');
const dropEl = $('cDrop'); let depth = 0;
const dropShow = on => { if (!on) depth = 0; dropEl.hidden = !on; chatEl.classList.toggle('drag', !!on); };
window.addEventListener('dragenter', e => { if (editorOpen()) return; e.stopPropagation(); if (!hasFiles(e.dataTransfer)) return; e.preventDefault(); depth++; dropShow(true); }, true);
window.addEventListener('dragover', e => {
  if (editorOpen()) return; e.stopPropagation();
  if (!hasFiles(e.dataTransfer)) { if (!isTextField(e.target)) { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'none'; } return; }
  e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; if (dropEl.hidden) dropShow(true);
}, true);
window.addEventListener('dragleave', e => {
  if (editorOpen()) return; e.stopPropagation(); if (!hasFiles(e.dataTransfer)) return;
  depth = Math.max(0, depth - 1);
  const out = e.relatedTarget === null && (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= innerWidth || e.clientY >= innerHeight);
  if (!depth || out) dropShow(false);
}, true);
window.addEventListener('drop', e => {
  if (editorOpen()) return; e.stopPropagation(); dropShow(false);
  const dt = e.dataTransfer; if (!dt) return;
  if (!hasFiles(dt) && isTextField(e.target)) return;
  e.preventDefault();
  const files = [...dt.files];
  const entries = [...(dt.items || [])].map(i => i.kind === 'file' && i.webkitGetAsEntry ? i.webkitGetAsEntry() : null).filter(Boolean);
  if (entries.some(en => en.isDirectory) && A.filesFromEntries) {
    A.filesFromEntries(entries).then(r => { if (r.files.length) addToTray(r.files); else toast('No scans found in that folder.'); if (r.skipped) toast(r.skipped + ' other ' + plural(r.skipped, 'file') + ' skipped'); }, () => toast("Couldn't read that folder."));
  } else if (files.length) addToTray(files);
  else toast("Drag scan files from your computer. A picture from a web page can't be used.");
}, true);
['dragend', 'blur'].forEach(t => window.addEventListener(t, () => dropShow(false)));
window.addEventListener('paste', e => {
  if (editorOpen() || (isTextField(e.target) && e.target !== pill) || document.querySelector('dialog[open]')) return;   // v21: the composer field accepts pasted scans too
  const cd = e.clipboardData; if (!cd) return;
  let f = [...(cd.files || [])];
  if (!f.length) f = [...(cd.items || [])].filter(i => i.kind === 'file').map(i => i.getAsFile()).filter(Boolean);   // some browsers only list a copied picture under items
  if (!f.length) return;
  e.stopPropagation(); e.preventDefault();
  let k = 0;   // a pasted screenshot is called "image.png": give each a clear name
  f = f.map(x => (!x.name || /^image\.\w+$/i.test(x.name)) && /^image\//.test(x.type)
    ? new File([x], 'pasted-image' + (f.length > 1 ? '-' + (++k) : '') + '.' + (x.type.split('/')[1] || 'png').replace('jpeg', 'jpg'), {type: x.type, lastModified: x.lastModified}) : x);
  addToTray(f);
}, true);
window.addEventListener('keydown', e => {
  if (editorOpen() || isTextField(e.target) || document.querySelector('dialog[open]')) return;
  e.stopPropagation();   // the editor's shortcuts (undo, zoom, space to pan) only work while it is open
  if (e.key === 'Enter' && !e.shiftKey && tray.length && (!e.target || e.target === document.body || e.target === document.documentElement)) { e.preventDefault(); send(); }
}, true);

// the editor shows the settings only until the engine has images (it adds / removes body.has-images itself)
new MutationObserver(() => ED.classList.toggle('ed-noimg', !document.body.classList.contains('has-images'))).observe(document.body, {attributes: true, attributeFilter: ['class']});
renderTray();
window.JRNChat = {addToTray, send, sendDrive, tray, openEditor, closeEditor, makeZip, clearChat, get latest() { return latest; }, get busy() { return busy; }};
})();
