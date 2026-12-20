/* JustRemoveNames: high-craft motion layer (staged, not deployed).
   Adds the 10 "High Craft Transitions" as progressive enhancement. It never changes what a control does,
   except destructive actions (#cClear, #bClearBoxes, #bRemove) which need a press-and-hold with pointer/touch.
   No detection code is touched. Honours prefers-reduced-motion. */
(() => {
'use strict';
if (window.JRNMotion) return;
const reducedMQ = matchMedia('(prefers-reduced-motion: reduce)');
const fineMQ = matchMedia('(hover: hover) and (pointer: fine)');
const reduced = () => reducedMQ.matches;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fired = Object.create(null);           // test/telemetry counters
const mark = k => { fired[k] = (fired[k] || 0) + 1; };

const isHome = !!$('#chat');
const isGuide = !!$('main#main article.guide') || /\/guides\//.test(location.pathname);


/* Nodes the app adds later (reply buttons, gate dialog) are wired lazily through event delegation. */
const lateHooks = [];
function onLateNodes(fn) { lateHooks.push(fn); }
function startLateWatcher() {
  let t = 0;
  const run = () => { clearTimeout(t); t = setTimeout(() => lateHooks.forEach(fn => { try { fn(); } catch (e) { console.warn('[motion]', e); } }), 30); };
  ['pointerover', 'pointerdown', 'focusin', 'click'].forEach(ev => document.addEventListener(ev, run, true));
  document.addEventListener('jrn-gate-unlocked', run);
}
/* ================= 1. Toggle squash ================= */
function initSquash() {
  const travel = el => el.id === 'cAllText' ? 16 : 20;
  document.addEventListener('change', e => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement) || el.type !== 'checkbox') return;
    if (el.id !== 'cAllText' && !el.classList.contains('switch')) return;
    mark('toggleSquash');
    if (reduced()) return;
    const t = travel(el), on = el.checked;
    el.style.setProperty('--hc-from', (on ? 0 : t) + 'px');
    el.style.setProperty('--hc-mid', (t * (on ? .42 : .58)) + 'px');
    el.style.setProperty('--hc-to', (on ? t : 0) + 'px');
    el.classList.remove('hc-sq'); void el.offsetWidth; el.classList.add('hc-sq');
    clearTimeout(el._hcSq); el._hcSq = setTimeout(() => el.classList.remove('hc-sq'), 480);
  }, true);
}

/* ================= 2. Hold to confirm ================= */
const HOLD_SEL = '#cClear, #bClearBoxes, #bRemove';
const HOLD_MS = 900;
function initHold() {
  let st = null;   // {btn, t0, raf, done, pid}
  const fillOf = btn => {
    let f = btn.querySelector(':scope > .hc-hold-fill');
    if (!f) { f = document.createElement('span'); f.className = 'hc-hold-fill'; f.setAttribute('aria-hidden', 'true'); btn.prepend(f); btn.classList.add('hc-hold'); }
    return f;
  };
  const setP = (btn, p) => btn.style.setProperty('--hc-p', p.toFixed(3));
  const hint = (btn, on) => {
    let h = btn._hcHint;
    if (!h && on) {
      h = btn._hcHint = document.createElement('span'); h.className = 'hc-hold-hint'; h.setAttribute('role', 'status');
      h.textContent = 'Hold to confirm'; btn.appendChild(h);
    }
    if (h) { h.classList.toggle('on', on); clearTimeout(h._t); if (on) h._t = setTimeout(() => h.classList.remove('on'), 1400); }
  };
  const drain = btn => { btn.classList.remove('hc-holding'); setP(btn, 0); };
  const stop = () => { if (st) { cancelAnimationFrame(st.raf); } };
  function tick() {
    if (!st) return;
    const p = clamp((performance.now() - st.t0) / HOLD_MS, 0, 1);
    setP(st.btn, p);
    if (p >= 1) { complete(); return; }
    st.raf = requestAnimationFrame(tick);
  }
  function complete() {
    const btn = st.btn; stop(); st = null;
    btn.classList.remove('hc-holding'); btn.classList.add('hc-held');
    btn._hcAllow = true; mark('holdConfirm');
    if (navigator.vibrate) try { navigator.vibrate(12); } catch {}
    btn.click();
    setTimeout(() => { btn.classList.remove('hc-held'); drain(btn); }, 260);
  }
  function cancel(showHint) {
    if (!st) return;
    const btn = st.btn; stop(); st = null; drain(btn);
    btn._hcSuppressUntil = performance.now() + 700;
    if (showHint) hint(btn, true);
    mark('holdCancel');
  }
  document.addEventListener('pointerdown', e => {
    const btn = e.target.closest && e.target.closest(HOLD_SEL);
    if (!btn || btn.disabled || (e.button != null && e.button !== 0)) return;
    fillOf(btn); btn.classList.add('hc-holding'); hint(btn, false);
    st = {btn, t0: performance.now(), pid: e.pointerId};
    st.raf = requestAnimationFrame(tick);
  }, true);
  const early = e => { if (st && (e.pointerId == null || e.pointerId === st.pid)) cancel(true); };
  document.addEventListener('pointerup', early, true);
  document.addEventListener('pointercancel', e => { if (st) cancel(false); }, true);
  document.addEventListener('pointermove', e => {
    if (!st) return;
    const r = st.btn.getBoundingClientRect();
    if (e.clientX < r.left - 12 || e.clientX > r.right + 12 || e.clientY < r.top - 12 || e.clientY > r.bottom + 12) cancel(false);
  }, true);
  document.addEventListener('click', e => {
    const btn = e.target.closest && e.target.closest(HOLD_SEL);
    if (!btn) return;
    if (e.detail === 0 && !btn._hcAllow) return;      // keyboard / assistive activation stays a normal click
    if (btn._hcAllow) { btn._hcAllow = false; btn._hcSkipNative = performance.now() + 800; return; }
    if (btn._hcSkipNative && performance.now() < btn._hcSkipNative) { btn._hcSkipNative = 0; e.preventDefault(); e.stopImmediatePropagation(); return; }
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  document.addEventListener('contextmenu', e => { if (e.target.closest && e.target.closest(HOLD_SEL)) e.preventDefault(); }, true);
  $$(HOLD_SEL).forEach(b => { fillOf(b); if (!b.title) b.title = 'Press and hold to confirm'; });
}

/* ================= 3. Magnetic button ================= */
const MAG_SEL = '.c-acts .c-btn[data-act=download], #cSend, #edDone, #jgSend, #jgVerify, header.site .util a.open, .cta a.btn-o, a.back';
function initMagnetic() {
  const wired = new WeakSet();
  function wire(btn) {
    if (wired.has(btn)) return; wired.add(btn);
    btn.classList.add('hc-mag');
    if (!btn.querySelector(':scope > .hc-mag-in')) {
      const w = document.createElement('span'); w.className = 'hc-mag-in';
      while (btn.firstChild) w.appendChild(btn.firstChild);
      btn.appendChild(w);
    }
    let raf = 0, tx = 0, ty = 0;
    const apply = () => {
      raf = 0;
      const inn = btn.querySelector(':scope > .hc-mag-in');
      btn.style.transform = 'translate(' + tx.toFixed(2) + 'px,' + ty.toFixed(2) + 'px)';
      if (inn) inn.style.transform = 'translate(' + (tx * .55).toFixed(2) + 'px,' + (ty * .55).toFixed(2) + 'px)';
    };
    btn.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse' || !fineMQ.matches || reduced() || btn.disabled || btn.classList.contains('hc-b2p-run')) return;
      const r = btn.getBoundingClientRect();
      const cx = r.left + r.width / 2 - tx, cy = r.top + r.height / 2 - ty;   // rect includes current translate
      tx = clamp((e.clientX - cx) * .22, -9, 9); ty = clamp((e.clientY - cy) * .3, -6, 6);
      btn.classList.add('hc-mag-live');
      if (!raf) raf = requestAnimationFrame(apply);
      mark('magnetic');
    });
    const reset = () => {
      btn.classList.remove('hc-mag-live'); tx = 0; ty = 0;
      if (!raf) raf = requestAnimationFrame(apply);
      setTimeout(() => { if (!btn.classList.contains('hc-mag-live')) { btn.style.transform = ''; const i = btn.querySelector(':scope > .hc-mag-in'); if (i) i.style.transform = ''; } }, 480);
    };
    btn.addEventListener('pointerleave', reset);
    btn.addEventListener('blur', reset);
  }
  const scan = () => $$(MAG_SEL).forEach(wire);
  scan();
  onLateNodes(scan);
}

/* ================= 4. Tap pill glide ================= */
function initPill() {
  $$('.seg').forEach(seg => {
    if (seg._hcPill) return;
    const pill = document.createElement('span'); pill.className = 'hc-pill'; pill.setAttribute('aria-hidden', 'true');
    seg.prepend(pill); seg.classList.add('hc-seg'); seg._hcPill = pill;
    let cur = null, ready = false;
    const sel = () => $('button.on, button[aria-pressed=true]', seg);
    const place = (animate) => {
      const b = sel();
      if (!b || !b.offsetWidth) { pill.style.opacity = '0'; if (seg.classList.contains('hc-seg-on')) seg.classList.remove('hc-seg-on'); cur = null; return; }
      const L = b.offsetLeft, W = b.offsetWidth, T = b.offsetTop, H = b.offsetHeight;
      pill.style.opacity = '1'; pill.style.top = T + 'px'; pill.style.height = H + 'px';
      pill.style.borderRadius = getComputedStyle(b).borderRadius;
      const prevL = cur ? cur.L : L;
      pill.classList.remove('hc-lead-r', 'hc-lead-l');
      if (animate && ready && !reduced() && cur && Math.abs(L - prevL) > 1) {
        // leading edge goes first: stretch the pill across both positions, then let the trailing edge catch up
        const nL = Math.min(prevL, L), nR = Math.max(prevL + cur.W, L + W);
        pill.style.transition = 'none';
        pill.style.left = prevL + 'px'; pill.style.width = cur.W + 'px'; void pill.offsetWidth;
        pill.style.transition = '';
        pill.classList.add(L > prevL ? 'hc-lead-r' : 'hc-lead-l');
        pill.style.left = nL + 'px'; pill.style.width = (nR - nL) + 'px';
        clearTimeout(pill._t);
        pill._t = setTimeout(() => { pill.style.left = L + 'px'; pill.style.width = W + 'px'; }, 150);
        setTimeout(() => pill.classList.remove('hc-lead-r', 'hc-lead-l'), 640);
        mark('pillGlide');
      } else {
        if (!animate || reduced()) { pill.style.transition = 'none'; }
        pill.style.left = L + 'px'; pill.style.width = W + 'px';
        if (!animate || reduced()) { void pill.offsetWidth; pill.style.transition = ''; }
      }
      cur = {L, W}; if (!seg.classList.contains('hc-seg-on')) seg.classList.add('hc-seg-on'); ready = true;
    };
    new MutationObserver(ms => { if (ms.some(m => m.target !== pill)) place(true); }).observe(seg, {attributes: true, subtree: true, attributeFilter: ['class', 'aria-pressed']});
    new ResizeObserver(() => place(false)).observe(seg);
    seg.addEventListener('click', () => requestAnimationFrame(() => place(true)));
    place(false);
    seg._hcPlace = place;
  });
}

/* ================= 5. Skeleton handoff ================= */
function initSkeleton() {
  const log = $('#cLog'); if (!log) return;
  const run = grid => {
    if (grid._hcSk) return; grid._hcSk = true;
    const cells = $$('.c-cell', grid); if (!cells.length) return;
    mark('skeleton');
    cells.forEach((cell, i) => {
      const sk = document.createElement('span'); sk.className = 'hc-skel'; sk.setAttribute('aria-hidden', 'true');
      cell.classList.add('hc-sk'); cell.appendChild(sk);
      if (reduced()) { setTimeout(() => { sk.remove(); cell.classList.remove('hc-sk'); }, 10); return; }
      setTimeout(() => sk.classList.add('hc-skel-out'), 260 + i * 110);
      setTimeout(() => { sk.remove(); cell.classList.remove('hc-sk'); }, 260 + i * 110 + 1050);
    });
  };
  const scan = () => $$('.c-grid.c-clean', log).forEach(run);
  let poll = 0;
  const startPoll = () => {
    if (poll) return;
    const t0 = performance.now();
    poll = setInterval(() => {
      scan();
      const busy = log.querySelector('[data-msg=typing], [data-msg=drive-progress]');
      if ((!busy && performance.now() - t0 > 1500) || performance.now() - t0 > 600000) { clearInterval(poll); poll = 0; setTimeout(scan, 400); }
    }, 150);
  };
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('#cSend')) startPoll(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target && e.target.id === 'cPill') startPoll(); }, true);
}

/* ================= 6. Button to progress ================= */
function initB2P() {
  const busyRe = /^(Zipping…|Making link…|Sending…|Checking…)$/;
  const states = new WeakMap();
  function start(btn) {
    if (states.has(btn)) return;
    btn.classList.add('hc-b2p');
    let track = btn.querySelector(':scope > .hc-b2p-track');
    if (!track) { track = document.createElement('span'); track.className = 'hc-b2p-track'; track.setAttribute('aria-hidden', 'true'); track.appendChild(document.createElement('i')); btn.appendChild(track); }
    const s = {t0: performance.now(), p: 0, raf: 0, track};
    states.set(btn, s); mark('buttonProgress');
    const loop = () => {
      const el = (performance.now() - s.t0) / 1000;
      s.p = Math.min(.9, 1 - Math.exp(-el / 1.1)) * (reduced() ? 1 : 1);
      btn.style.setProperty('--hc-bp', s.p.toFixed(3));
      if (s.p < .9) s.raf = requestAnimationFrame(loop);
    };
    btn.classList.remove('hc-b2p-done');
    btn.classList.add('hc-b2p-run');
    loop();
  }
  function finish(btn) {
    const s = states.get(btn); if (!s) return;
    states.delete(btn); cancelAnimationFrame(s.raf);
    const wait = Math.max(0, 450 - (performance.now() - s.t0));   // let very fast jobs still read as progress
    setTimeout(() => {
      btn.style.setProperty('--hc-bp', '1'); btn.classList.add('hc-b2p-done');
      setTimeout(() => {
        btn.classList.remove('hc-b2p-run');
        setTimeout(() => { btn.classList.remove('hc-b2p-done'); btn.style.setProperty('--hc-bp', '0'); }, 420);
      }, reduced() ? 0 : 260);
    }, reduced() ? 0 : wait);
  }
  const check = btn => {
    const t = (btn.textContent || '').trim();
    if (busyRe.test(t)) start(btn); else finish(btn);
  };
  const watch = btn => {
    if (btn._hcB2P) return; btn._hcB2P = true;
    new MutationObserver(() => check(btn)).observe(btn, {childList: true, subtree: true, characterData: true});
  };
  const scan = () => $$('.c-acts .c-btn[data-act=download], .c-acts .c-btn[data-act=link], #jgSend, #jgVerify').forEach(watch);
  scan();
  onLateNodes(scan);
}

/* ================= 7. Origin aware menu ================= */
function initOriginMenu() {
  const menu = $('#cMenu'), btn = $('#cMenuBtn'); if (!menu || !btn) return;
  menu.classList.add('hc-origin');
  const setOrigin = () => {
    const m = menu.getBoundingClientRect(), b = btn.getBoundingClientRect();
    if (!m.width) return;
    menu.style.setProperty('--hc-ox', clamp(b.left + b.width / 2 - m.left, 0, m.width).toFixed(1) + 'px');
    menu.style.setProperty('--hc-oy', clamp(b.top + b.height / 2 - m.top, -80, 0).toFixed(1) + 'px');
  };
  new MutationObserver(() => {
    if (!menu.hidden) {
      menu.classList.remove('hc-menu-in');
      // measure while laid out
      const prev = menu.style.visibility; menu.style.visibility = 'hidden';
      setOrigin(); menu.style.visibility = prev;
      mark('originMenu');
      requestAnimationFrame(() => requestAnimationFrame(() => menu.classList.add('hc-menu-in')));
    } else menu.classList.remove('hc-menu-in');
  }).observe(menu, {attributes: true, attributeFilter: ['hidden']});
}

/* ================= 8. Search expand (guides) ================= */
function initSearch() {
  if (!isGuide) return;
  const nav = $('header.site .util'); if (!nav || $('.hc-sx')) return;
  const wrap = document.createElement('div'); wrap.className = 'hc-sx';
  wrap.innerHTML = '<button type="button" class="hc-sx-btn" aria-label="Search this guide" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg></button>' +
    '<input type="search" placeholder="Search this guide" aria-label="Search this guide" autocomplete="off" spellcheck="false" tabindex="-1">' +
    '<kbd aria-hidden="true">/</kbd><div class="hc-sx-res" hidden role="listbox" aria-label="Matching sections"></div>';
  nav.insertBefore(wrap, nav.firstChild);
  const btn = $('.hc-sx-btn', wrap), inp = $('input', wrap), res = $('.hc-sx-res', wrap);
  const heads = $$('article.guide h2, article.guide h3, article.guide ol.howto li');
  let sel = -1, items = [];
  const open = () => { wrap.classList.add('hc-open'); btn.setAttribute('aria-expanded', 'true'); inp.tabIndex = 0; inp.focus(); mark('searchExpand'); };
  const close = () => { wrap.classList.remove('hc-open'); btn.setAttribute('aria-expanded', 'false'); inp.tabIndex = -1; inp.value = ''; res.hidden = true; };
  const label = h => (h.matches('li') ? h.textContent.split('.')[0] : h.textContent).trim();
  function render() {
    const q = inp.value.trim().toLowerCase();
    res.textContent = ''; sel = -1;
    if (!q) { res.hidden = true; return; }
    items = heads.filter(h => h.textContent.toLowerCase().includes(q)).slice(0, 8);
    if (!items.length) { const n = document.createElement('div'); n.className = 'hc-sx-none'; n.textContent = 'No matching sections'; res.appendChild(n); }
    items.forEach((h, i) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'option'); b.textContent = label(h); b.onclick = () => go(i); res.appendChild(b); });
    res.hidden = false;
  }
  function go(i) {
    const h = items[i]; if (!h) return;
    close();
    h.scrollIntoView({behavior: reduced() ? 'auto' : 'smooth', block: 'start'});
    h.classList.remove('hc-flash'); void h.offsetWidth; h.classList.add('hc-flash');
    setTimeout(() => h.classList.remove('hc-flash'), 1700);
  }
  btn.addEventListener('click', () => { if (!wrap.classList.contains('hc-open')) open(); else if (!inp.value) close(); else inp.focus(); });
  inp.addEventListener('input', render);
  inp.addEventListener('keydown', e => {
    const bs = $$('button', res);
    if (e.key === 'Escape') { e.preventDefault(); close(); btn.focus(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!bs.length) return; sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length; bs.forEach((b, i) => b.classList.toggle('sel', i === sel)); }
    else if (e.key === 'Enter') { e.preventDefault(); go(sel >= 0 ? sel : 0); }
  });
  document.addEventListener('keydown', e => {
    if (e.key === '/' && !e.metaKey && !e.ctrlKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) { e.preventDefault(); open(); }
  });
  document.addEventListener('click', e => { if (wrap.classList.contains('hc-open') && !wrap.contains(e.target)) close(); });
}

/* ================= 9. Velocity tilt ================= */
function initTilt() {
  const ranges = $$('input[type=range]'); if (!ranges.length) return;
  const bub = document.createElement('div'); bub.className = 'hc-vt'; bub.setAttribute('aria-hidden', 'true');
  let active = null, lastX = 0, lastT = 0, vel = 0, tilt = 0, raf = 0, idleT = 0;
  const unit = el => /^(bTop|bBottom|bLeft|bRight)$/.test(el.id) ? '%' : el.id === 'wmOpacity' ? '%' : el.id === 'wmSize' ? '%' : '';
  const text = el => {
    const v = +el.value;
    if (el.id === 'scrub') { const s = Math.round(v); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
    return (Math.round(v * 10) / 10) + unit(el);
  };
  const pos = () => {
    const el = active; if (!el) return;
    const r = el.getBoundingClientRect(), min = +el.min || 0, max = +el.max || 100, f = (max > min) ? (+el.value - min) / (max - min) : 0;
    const thumb = 18, x = r.left + thumb / 2 + f * (r.width - thumb);
    bub.textContent = text(el);
    bub.style.left = x + 'px'; bub.style.top = (r.top + r.height / 2) + 'px';
  };
  const frame = () => {
    raf = 0;
    if (!active) { tilt += (0 - tilt) * .25; }
    else tilt += (clamp(vel * .012, -22, 22) - tilt) * .35;
    vel *= .86;
    bub.style.setProperty('--hc-tilt', tilt.toFixed(2) + 'deg');
    pos();
    if (active || Math.abs(tilt) > .05 || bub.classList.contains('on')) raf = requestAnimationFrame(frame);
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  const begin = el => { if (!bub.isConnected) document.body.appendChild(bub); active = el; lastX = null; vel = 0; bub.classList.add('on'); clearTimeout(idleT); mark('velocityTilt'); kick(); };
  const move = (x) => {
    if (!active) return;
    const now = performance.now();
    if (lastX != null) { const dt = Math.max(8, now - lastT); vel = vel * .5 + ((x - lastX) / dt * 1000) * .5; }
    lastX = x; lastT = now; pos();
    clearTimeout(idleT); idleT = setTimeout(() => { vel = 0; }, 90);
    kick();
  };
  const end = () => { if (!active) return; active = null; vel = 0; bub.classList.remove('on'); kick(); };
  ranges.forEach(el => {
    el.addEventListener('pointerdown', e => { begin(el); move(e.clientX); lastX = e.clientX; });
    el.addEventListener('input', () => { if (!active && document.activeElement === el) { begin(el); } pos(); });
    el.addEventListener('keydown', e => { if (/Arrow/.test(e.key)) { vel = /Right|Up/.test(e.key) ? 700 : -700; } });
    el.addEventListener('keyup', () => { vel = 0; });
    el.addEventListener('blur', end);
  });
  window.addEventListener('pointermove', e => move(e.clientX), {passive: true});
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
}

/* ================= 10. Liquid heart ================= */
function initHeart() {
  const credits = $$('.jrn-credit'); if (!credits.length) return;
  const KEY = 'jrn-appreciated';
  let uid = 0;
  credits.forEach(c => {
    if ($('.hc-heart', c)) return;
    const id = 'hcH' + (++uid);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'hc-heart';
    b.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-label', 'Show appreciation');
    b.title = 'Show appreciation';
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><defs><clipPath id="' + id + '"><path d="M12 20.6S3.2 15.4 3.2 9.3A4.6 4.6 0 0 1 12 7.2a4.6 4.6 0 0 1 8.8 2.1c0 6.1-8.8 11.3-8.8 11.3z"/></clipPath></defs>' +
      '<g clip-path="url(#' + id + ')"><g class="hc-h-liq"><path class="hc-h-wave" d="M-24 1.2q3-1.6 6 0t6 0t6 0t6 0t6 0t6 0t6 0t6 0V26H-24z"/></g></g>' +
      '<path class="hc-h-line" d="M12 20.6S3.2 15.4 3.2 9.3A4.6 4.6 0 0 1 12 7.2a4.6 4.6 0 0 1 8.8 2.1c0 6.1-8.8 11.3-8.8 11.3z"/></svg>';
    const liq = $('.hc-h-liq', b);
    const set = on => {
      b.classList.toggle('hc-liked', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
      // liquid group: y=0 puts the wave top near the top of the heart; y=22 empties it
      liq.style.transform = 'translateY(' + (on ? -1 : 22) + 'px)';
    };
    let on = false; try { on = localStorage.getItem(KEY) === '1'; } catch {}
    liq.style.transition = 'none'; set(on); requestAnimationFrame(() => { liq.style.transition = ''; });
    b.addEventListener('click', () => {
      on = !on; set(on); mark('liquidHeart');
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch {}
      if (!reduced()) { b.classList.remove('hc-pop'); void b.offsetWidth; b.classList.add('hc-pop'); }
    });
    c.appendChild(b);
  });
}

function boot() {
  document.documentElement.classList.add('hc-motion');
  const safe = (n, f) => { try { f(); } catch (e) { console.warn('[motion] ' + n, e); } };
  safe('squash', initSquash); safe('hold', initHold); safe('magnetic', initMagnetic); safe('pill', initPill);
  safe('skeleton', initSkeleton); safe('b2p', initB2P); safe('origin', initOriginMenu); safe('search', initSearch);
  safe('tilt', initTilt); safe('heart', initHeart); safe('late', startLateWatcher);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
window.JRNMotion = {fired, reduced};
})();
