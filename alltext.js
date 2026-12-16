/* JustRemoveNames v20: "Black out all text" (opt-in switch on the homepage).
   The engine (unchanged) lists every text region it found in img.dets: identifiers it covers and the measurements, labels and annotations it keeps.
   With the switch on, chat.js switches every listed region on. This module then looks for text the engine's list missed or only partly covered
   (e.g. yellow "HEMO" / "RT-OVARY" labels on the scan, "S8", the rest of a partly covered word) and adds solid black boxes over it.
   It only reads pixels (img.canvas, video frames) and only adds boxes; with the switch off nothing here runs. */
(() => {
'use strict';
const now = () => performance.now();

// ---------- pixels ----------
function greyOpen(v, W, H, r) {   // morphological opening (min then max) with a (2r+1) square: the local background without thin bright strokes
  const pass = (src, horiz, isMin) => {
    const dst = new Float32Array(W * H), n = horiz ? W : H, step = horiz ? 1 : W, lines = horiz ? H : W, lstep = horiz ? W : 1;
    const dq = new Int32Array(n);
    for (let l = 0; l < lines; l++) {
      const base = l * lstep; let head = 0, tail = 0;
      for (let i = 0; i < n + r; i++) {
        if (i < n) {
          const val = src[base + i * step];
          while (tail > head && (isMin ? src[base + dq[tail - 1] * step] >= val : src[base + dq[tail - 1] * step] <= val)) tail--;
          dq[tail++] = i;
        }
        const o = i - r;                       // window [o-r, o+r] is complete once i = o + r
        if (o >= 0) {
          while (dq[head] < o - r) head++;
          dst[base + o * step] = src[base + dq[head] * step];
        }
      }
    }
    return dst;
  };
  let a = pass(v, true, true); a = pass(a, false, true);
  a = pass(a, true, false); a = pass(a, false, false);
  return a;
}
function inkOf(data, W, H) {
  const v = new Float32Array(W * H);
  for (let i = 0, j = 0; i < W * H; i++, j += 4) v[i] = Math.max(data[j], data[j + 1], data[j + 2]);
  const bg = greyOpen(v, W, H, 7), ink = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) ink[i] = (v[i] > 110 && v[i] - bg[i] > 45) ? 1 : 0;
  return ink;
}
function components(mask, W, H) {
  const lab = new Int32Array(W * H), out = [], stack = new Int32Array(W * H);
  let n = 0;
  for (let s = 0; s < W * H; s++) {
    if (!mask[s] || lab[s]) continue;
    n++; let sp = 0; stack[sp++] = s; lab[s] = n;
    let x0 = W, y0 = H, x1 = -1, y1 = -1, a = 0;
    while (sp) {
      const p = stack[--sp], px = p % W, py = (p - px) / W; a++;
      if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const qx = px + dx, qy = py + dy; if ((dx === 0 && dy === 0) || qx < 0 || qy < 0 || qx >= W || qy >= H) continue;
        const q = qy * W + qx; if (mask[q] && !lab[q]) { lab[q] = n; stack[sp++] = q; }
      }
    }
    if (a >= 3) out.push({id: n, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, a});
  }
  return {lab, list: out};
}
const isLine = g => (g.w > 5 * Math.max(2, g.h) && g.h <= 4) || (g.h > 5 * Math.max(2, g.w) && g.w <= 4);
function groupGlyphs(G) {
  const P = G.map((_, i) => i);
  const f = i => { while (P[i] !== i) { P[i] = P[P[i]]; i = P[i]; } return i; };
  for (let i = 0; i < G.length; i++) {
    const a = G[i]; if (isLine(a)) continue;
    for (let j = i + 1; j < G.length; j++) {
      const b = G[j]; if (isLine(b)) continue;
      const ov = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ov < 0.5 * Math.min(a.h, b.h)) continue;
      if (Math.max(a.h, b.h) > 2.6 * Math.min(a.h, b.h) && Math.min(a.h, b.h) >= 4) continue;
      const gap = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w);
      if (gap > 0.9 * Math.max(a.h, b.h) + 2) continue;
      P[f(i)] = f(j);
    }
  }
  const m = new Map();
  G.forEach((g, i) => { const k = f(i); if (!m.has(k)) m.set(k, []); m.get(k).push(g); });
  return [...m.values()];
}

// ---------- coverage by the boxes already on ----------
function coverMask(img, W, H) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', {willReadFrequently: true}); x.fillStyle = '#000';
  for (const r of window.__scanAnon && img.dets ? rectsOf(img) : []) {
    const x0 = Math.floor(r.x * W), y0 = Math.floor(r.y * H), x1 = Math.ceil((r.x + r.w) * W), y1 = Math.ceil((r.y + r.h) * H);
    x.fillRect(x0, y0, x1 - x0, y1 - y0);
  }
  const d = x.getImageData(0, 0, W, H).data, m = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) m[i] = d[i * 4 + 3] > 127 ? 1 : 0;
  return m;
}
let rectsOf = img => img.dets.filter(d => d.on);

// ---------- OCR of candidate crops (own Tesseract worker, same local files as the engine) ----------
let wkP = null;
function worker() {
  const BASE = new URL('vendor/', location.href).href;
  return wkP ||= Tesseract.createWorker('eng', 1, {workerPath: BASE + 'worker.min.js', corePath: BASE + 'tesseract-core', langPath: BASE + 'lang', gzip: true}).catch(e => { wkP = null; throw e; });
}
async function readCrop(c, psms) {
  const w = await worker(), out = [];
  for (const psm of psms) {
    await w.setParameters({tessedit_pageseg_mode: String(psm)});
    const {data} = await w.recognize(c);
    for (const wd of data.words || []) { const t = (wd.text || '').trim(); if (t) out.push({t, conf: wd.confidence}); }
  }
  return out;
}
const alnum = t => (t.match(/[A-Za-z0-9]/g) || []).length;
const letters = t => (t.match(/[A-Za-z]/g) || []).length;
// an OCR read that looks like real text: 3+ letters/digits (mostly alnum, not one repeated character), a decimal like "1.1", a signed number like "-4",
// or a short letter+digit code like "S8" / "C6"
function textLike(t) {
  t = (t || '').trim();
  const a = t.replace(/[^A-Za-z0-9]/g, '');
  if (/^[-+]\d{1,3}$/.test(t) || /^\d{1,3}[.,]\d{1,2}$/.test(t) || /^([A-Za-z]\d|\d[A-Za-z])$/.test(t)) return true;
  if (/[,;:'"“”‘’~*_=<>|«»™°]/.test(t)) return false;   // punctuation Tesseract invents on speckle
  if (a.length < 3 || a.length < 0.7 * t.length) return false;
  if (new Set(a.toLowerCase()).size < 2) return false;
  return true;
}
// caliper cross (+ / x drawn from thick bars): a centred vertical bar crossing a horizontal bar that reaches both sides, corners mostly empty
function isCaliperMarker(ink, lab, ids, W, x0, y0, w, h) {
  if (h < 5 || w < 5 || w / h < 0.6 || w / h > 2.6) return false;
  const sub = [];
  let fill = 0;
  for (let y = 0; y < h; y++) { const row = []; for (let x = 0; x < w; x++) { const p = (y0 + y) * W + x0 + x; const on = ink[p] && ids.has(lab[p]) ? 1 : 0; row.push(on); fill += on; } sub.push(row); }
  fill /= w * h; if (fill >= 0.55) return false;
  const rows = sub.map(r => r.reduce((a, b) => a + b, 0) / w), cols = [];
  for (let x = 0; x < w; x++) { let sN = 0; for (let y = 0; y < h; y++) sN += sub[y][x]; cols.push(sN / h); }
  let r = 0, c = 0; rows.forEach((v, i) => { if (v > rows[r]) r = i; }); cols.forEach((v, i) => { if (v > cols[c]) c = i; });
  if (rows[r] < 0.6 || cols[c] < 0.6) return false;
  if ((c + 0.5) / w < 0.3 || (c + 0.5) / w > 0.7) return false;
  let left = 0, right = 0, above = 0, below = 0;
  for (let x = 0; x < c - 1; x++) left += sub[r][x]; for (let x = c + 2; x < w; x++) right += sub[r][x];
  for (let y = 0; y < r - 1; y++) above += sub[y][c]; for (let y = r + 2; y < h; y++) below += sub[y][c];
  if (Math.min(left, right) < 2 || Math.min(left, right) < 0.5 * Math.max(left, right)) return false;
  return above + below >= 2;
}

// ---------- one frame ----------
async function analyseFrame(img, canvas, extra, stats, inkOverride, minGlyphArea) {
  const W = img.w, H = img.h;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', {willReadFrequently: true}); x.drawImage(canvas, 0, 0, W, H);
  const data = x.getImageData(0, 0, W, H).data;
  const ink = inkOverride || inkOf(data, W, H);
  const cov = coverMask(img, W, H);
  for (const r of extra) { const x0 = Math.max(0, Math.floor(r.x * W)), y0 = Math.max(0, Math.floor(r.y * H)), x1 = Math.min(W, Math.ceil((r.x + r.w) * W)), y1 = Math.min(H, Math.ceil((r.y + r.h) * H)); for (let y = y0; y < y1; y++) for (let xx = x0; xx < x1; xx++) cov[y * W + xx] = 1; }
  const {lab, list} = components(ink, W, H);
  const groups = groupGlyphs(minGlyphArea ? list.filter(g => g.a >= minGlyphArea) : list);
  const found = [];
  for (const grp of groups) {
    const ids = new Set(grp.map(g => g.id));
    const x0 = Math.min(...grp.map(g => g.x)), y0 = Math.min(...grp.map(g => g.y)), x1 = Math.max(...grp.map(g => g.x + g.w)), y1 = Math.max(...grp.map(g => g.y + g.h));
    const w = x1 - x0, h = y1 - y0;
    let area = 0, left = 0, col = 0; const compA = new Map(), compL = new Map();
    for (let y = y0; y < y1; y++) for (let xx = x0; xx < x1; xx++) {
      const p = y * W + xx; if (!ids.has(lab[p])) continue;
      area++; compA.set(lab[p], (compA.get(lab[p]) || 0) + 1); if (!cov[p]) { left++; compL.set(lab[p], (compL.get(lab[p]) || 0) + 1); }
      const j = p * 4, mx = Math.max(data[j], data[j + 1], data[j + 2]), mn = Math.min(data[j], data[j + 1], data[j + 2]);
      if (mx > 0 && (mx - mn) / mx > 0.25) col++;
    }
    // leftover if enough of the group's ink is still visible, or if a whole glyph of it is (a partly covered word whose tail sticks out)
    let glyphLeft = false;
    for (const [id, a] of compA) if (a >= 15 && (compL.get(id) || 0) / a >= 0.6) glyphLeft = true;
    if (area < 18 || h < 5 || (left / area < 0.08 && !glyphLeft)) continue;
    stats.cand++;
    const colFrac = col / area, coloured = colFrac >= 0.28;   // yellow labels on tissue are often anti-aliased / dim, so 0.28
    const hs = grp.map(g => g.h).sort((a, b) => a - b), mh = hs[hs.length >> 1];
    // coloured annotations (yellow labels, measurements, "S8"): letters, not caliper crosses / lines / dots
    let accept = false, why = '';
    const marker = isCaliperMarker(ink, lab, ids, W, x0, y0, w, h);
    const hasDash = grp.some(g => g.h <= 8 && g.w >= 20 && g.w >= 3 * g.h);   // a caliper's dotted line / scale dash joined to a marker
    if (coloured && mh >= 6 && area >= 30 && w <= 8.5 * h && !marker && !hasDash) { accept = true; why = 'coloured'; }
    if (!accept && h >= 6 && !(grp.length === 1 && (w <= 1.3 * h || isLine(grp[0]))) && h <= 0.12 * H) {
      // binarised crop holding only this group's strokes
      const mx = Math.round(0.8 * h) + 6, my = Math.round(0.6 * h) + 6;
      const cx0 = Math.max(0, x0 - mx), cy0 = Math.max(0, y0 - my), cx1 = Math.min(W, x1 + mx), cy1 = Math.min(H, y1 + my);
      const cc = document.createElement('canvas'); cc.width = cx1 - cx0; cc.height = cy1 - cy0;
      const cx = cc.getContext('2d'), id = cx.createImageData(cc.width, cc.height);
      for (let y = cy0; y < cy1; y++) for (let xx = cx0; xx < cx1; xx++) {
        const k = ((y - cy0) * cc.width + (xx - cx0)) * 4, on = (y >= y0 && y < y1 && xx >= x0 && xx < x1 && ids.has(lab[y * W + xx]));
        const val = on ? 0 : 255; id.data[k] = id.data[k + 1] = id.data[k + 2] = val; id.data[k + 3] = 255;
      }
      cx.putImageData(id, 0, 0);
      const s = Math.max(1, Math.min(5, 44 / h)), pad = 24;
      const bc = document.createElement('canvas'); bc.width = Math.round(cc.width * s) + 2 * pad; bc.height = Math.round(cc.height * s) + 2 * pad;
      const bx = bc.getContext('2d'); bx.fillStyle = '#fff'; bx.fillRect(0, 0, bc.width, bc.height); bx.imageSmoothingEnabled = true; bx.imageSmoothingQuality = 'high';
      bx.drawImage(cc, pad, pad, Math.round(cc.width * s), Math.round(cc.height * s));
      let reads = [];
      try { reads = await readCrop(bc, [7, 13]); stats.ocr++; } catch (e) { stats.ocrErr = String(e && e.message || e); }
      const good = marker ? [] : reads.filter(r => (r.conf >= 50 || (r.conf >= 44 && /\d/.test(r.t) && /[A-Za-z\/]/.test(r.t))) && textLike(r.t));
      const word = reads.filter(r => letters(r.t) >= 6);
      const unit = reads.filter(r => /\d/.test(r.t) && /(cm|mm|ml|cm2|cm3)\b/i.test(r.t.replace(/[^A-Za-z0-9]/g, ' ').trim() + ' ') || (/\d/.test(r.t) && /(cm|mm)/i.test(r.t) && r.conf >= 25));
      if (good.length) { accept = true; why = 'ocr:' + good.map(r => r.t + '@' + Math.round(r.conf)).join(' '); }
      else if (unit.length && grp.length >= 3) { accept = true; why = 'ocrunit:' + unit.map(r => r.t + '@' + Math.round(r.conf)).join(' '); }   // measurement text such as "D1 2.34 cm"
      else if (word.length && grp.length >= 4) { accept = true; why = 'ocrword:' + word.map(r => r.t).join(' '); }
      else if (grp.length >= 4 && reads.some(r => { const L = r.t.replace(/[^A-Za-z]/g, ''); return L.length >= 5 && L === L.toUpperCase() && r.t.replace(/[^A-Za-z]/g, '').length >= 0.7 * r.t.length; })) { const u = reads.filter(r => { const L = r.t.replace(/[^A-Za-z]/g, ''); return L.length >= 5 && L === L.toUpperCase(); }); accept = true; why = 'ocrcaps:' + u.map(r => r.t).join(' '); }   // e.g. "LIVER" read at low confidence
      if (window.__allTextDebug) (window.__allTextDebugList ||= []).push({box: [x0, y0, w, h], n: grp.length, coloured, reads: reads.map(r => r.t + '@' + Math.round(r.conf)), accept, why});
    } else if (window.__allTextDebug) (window.__allTextDebugList ||= []).push({box: [x0, y0, w, h], n: grp.length, coloured, accept, why});
    if (!accept) continue;
    const px = Math.max(3, 0.3 * h), py = Math.max(2, 0.25 * h);
    const bx0 = Math.max(0, x0 - px), by0 = Math.max(0, y0 - py), bx1 = Math.min(W, x1 + px), by1 = Math.min(H, y1 + py);
    found.push({x: bx0 / W, y: by0 / H, w: (bx1 - bx0) / W, h: (by1 - by0) / H, why});
  }
  return found;
}


// ---------- pixels of one frame ----------
function frameData(canvas, W, H) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', {willReadFrequently: true}); x.drawImage(canvas, 0, 0, W, H);
  return x.getImageData(0, 0, W, H).data;
}
// video / cine: burned-in text stays in the same place on every frame, speckle moves.
// Keep only ink that is present at the same pixel in at least 85% of the sampled frames.
function staticInk(frames, W, H) {
  const n = frames.length, count = new Uint16Array(W * H);
  for (const f of frames) {
    const ink = inkOf(frameData(f, W, H), W, H);
    for (let i = 0; i < W * H; i++) if (ink[i]) count[i]++;   // exact pixel: a 1 px tolerance made dense cine speckle look static
  }
  const need = Math.max(2, Math.ceil(0.85 * n)), out = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) out[i] = count[i] >= need ? 1 : 0;
  return out;
}


// clips: the engine's OCR also "reads" speckle inside the scan as short words, and those are kept (not identifiers).
// In all-text mode chat.js switches every region on, which would paint blocks over the scan. So on clips, a region that was
// kept by the engine is switched on again only if it sits on ink that stays in the same place across the sampled frames
// (burned-in text does, speckle does not). Identifiers the engine already covered stay covered.
function reviewClipDets(img, st, W, H, stats) {
  let off = 0;
  for (const d of img.dets || []) {
    if (d.src === 'alltext' || d.wasOn !== false) continue;
    const R = d.raw || d;
    const x0 = Math.max(0, Math.floor(R.x * W)), y0 = Math.max(0, Math.floor(R.y * H)), x1 = Math.min(W, Math.ceil((R.x + R.w) * W)), y1 = Math.min(H, Math.ceil((R.y + R.h) * H));
    let inkN = 0, stN = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const p = y * W + x; if (st[p]) stN++; }
    const frac = stN / Math.max(1, (x1 - x0) * (y1 - y0));
    if (stN < 12 || frac < 0.04) { d.on = false; off++; }
  }
  stats.clipSpeckleOff = off;
}

// ---------- video frames ----------
async function videoFrames(img) {
  const out = [];
  if (img.cine) {
    const n = img.cine.n, k = Math.min(n, 12);
    for (let i = 0; i < k; i++) out.push(await img.cine.frame(Math.min(n - 1, Math.floor(i * n / k))));
    return out;
  }
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = img.url;
  if (v.readyState < 2) await new Promise(r => { v.onloadeddata = r; v.onerror = r; setTimeout(r, 15000); });
  const d = img.duration || v.duration || 0, k = Math.max(1, Math.min(12, Math.ceil(d)));
  for (let i = 0; i < k; i++) {
    const t = Math.min(Math.max(0, d - 0.05), (i + 0.5) * d / k);
    await new Promise(r => { const done = () => { v.removeEventListener('seeked', done); r(); }; v.addEventListener('seeked', done); v.currentTime = t; setTimeout(done, 4000); });
    const c = document.createElement('canvas'); c.width = img.w; c.height = img.h; c.getContext('2d').drawImage(v, 0, 0, img.w, img.h); out.push(c);
  }
  v.removeAttribute('src'); v.load();
  return out;
}

async function sweep(img) {
  const stats = {cand: 0, ocr: 0, added: 0, ms: 0}, t0 = now(), extra = [];
  let frames = [img.canvas];
  const isClip = img.kind === 'VIDEO' || !!img.cine;
  if (isClip) { try { frames = await videoFrames(img); } catch (e) { console.error(e); frames = [img.canvas]; } }
  frames = frames.filter(Boolean);
  const addFound = found => { for (const r of found) {
    if (extra.some(o => Math.abs(o.x - r.x) < 0.01 && Math.abs(o.y - r.y) < 0.01 && Math.abs(o.w - r.w) < 0.01)) continue;
    extra.push(r);
  } };
  if (isClip) {
    // clips: only ink that stays put across frames is examined, so moving speckle is never blacked out.
    // With fewer than 3 readable frames there is no safe static test: keep the engine's own (padded) text boxes only.
    stats.mode = 'static';
    if (frames.length >= 3) {
      const st = staticInk(frames, img.w, img.h);
      reviewClipDets(img, st, img.w, img.h, stats);
      addFound(await analyseFrame(img, frames[0], extra, stats, st));
    }
  } else {
    stats.mode = 'still';
    for (const f of frames) addFound(await analyseFrame(img, f, extra, stats));
    // speckled stills (e.g. DICOM): tiny speckle dots chain neighbouring letters into one huge blob, so text inside it is never
    // examined. Only when such blobs exist, look again with the tiny dots left out.
    const W = img.w, H = img.h;
    if (frames.length) {
      const ink = inkOf(frameData(frames[0], W, H), W, H);
      const {list} = components(ink, W, H);
      const speckled = groupGlyphs(list).some(g => g.length >= 40);
      if (speckled) {
        stats.mode = 'still+despeckle';
        // 2x2 opening removes the single-pixel speckle dots that touch the letters
        const op = new Uint8Array(W * H);
        for (let y = 0; y + 1 < H; y++) for (let x = 0; x + 1 < W; x++) {
          const p = y * W + x;
          if (ink[p] && ink[p + 1] && ink[p + W] && ink[p + W + 1]) { op[p] = 1; op[p + 1] = 1; op[p + W] = 1; op[p + W + 1] = 1; }
        }
        addFound(await analyseFrame(img, frames[0], extra, stats, op));
      }
    }
  }
  let uid = 900000;
  for (const r of extra) img.dets.push({id: ++uid, key: 'alltext:' + r.x.toFixed(4) + ':' + r.y.toFixed(4), src: 'alltext', text: 'text', cls: 'TEXT', keep: false, on: true, user: true, allText: true, why: 'all-text', raw: {x: r.x, y: r.y, w: r.w, h: r.h}, x: r.x, y: r.y, w: r.w, h: r.h});
  stats.added = extra.length; stats.ms = Math.round(now() - t0); img._allTextSwept = true;
  (window.__allTextStats ||= []).push({label: img.label, kind: img.kind, frames: frames.length, ...stats});
  return stats;
}
async function sweepAll(imgs) {
  for (const img of imgs) {
    if (img._allTextSwept) continue;
    try { await sweep(img); } catch (e) { console.error(e); }
  }
}
window.JRNAllText = {sweepAll, analyseFrame, inkOf};
})();
