/* Scan Anonymiser: pixel maths with no DOM access.
   Loaded by pixel-worker.js (off the main thread) and, as a fallback, by index.html.
   Nothing here touches the network. */
'use strict';
(function (root) {
  function boxBlur(g, w, h, r) {
    const I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += g[y*w+x]; I[(y+1)*(w+1)+x+1] = I[y*(w+1)+x+1] + s; } }
    const o = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), x1 = Math.min(w, x + r + 1), y1 = Math.min(h, y + r + 1);
      o[y*w+x] = (I[y1*(w+1)+x1] - I[y0*(w+1)+x1] - I[y1*(w+1)+x0] + I[y0*(w+1)+x0]) / ((x1 - x0) * (y1 - y0));
    }
    return o;
  }
  function components(m, w, h) {
    const lab = new Int32Array(w * h), out = []; let L = 0; const st = [];
    for (let i = 0; i < w * h; i++) {
      if (!m[i] || lab[i]) continue;
      L++; const cc = {area: 0, x0: 1e9, y0: 1e9, x1: -1, y1: -1, pix: []}; st.push(i); lab[i] = L;
      while (st.length) {
        const p = st.pop(), px = p % w, py = (p / w) | 0; cc.area++; cc.pix.push(p);
        if (px < cc.x0) cc.x0 = px; if (px > cc.x1) cc.x1 = px; if (py < cc.y0) cc.y0 = py; if (py > cc.y1) cc.y1 = py;
        if (px > 0 && m[p-1] && !lab[p-1]) { lab[p-1] = L; st.push(p-1); }
        if (px < w-1 && m[p+1] && !lab[p+1]) { lab[p+1] = L; st.push(p+1); }
        if (py > 0 && m[p-w] && !lab[p-w]) { lab[p-w] = L; st.push(p-w); }
        if (py < h-1 && m[p+w] && !lab[p+w]) { lab[p+w] = L; st.push(p+w); }
      }
      out.push(cc);
    }
    return out;
  }
  function convexHull(P) {
    if (P.length < 3) return P;
    P = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0]-o[0])*(b[1]-o[1]) - (a[1]-o[1])*(b[0]-o[0]);
    const lo = [], up = [];
    for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length-2], lo[lo.length-1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cr(up[up.length-2], up[up.length-1], p) <= 0) up.pop(); up.push(p); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  function fillPolygon(poly, w, h, mask) {          // scanline fill of a convex polygon
    const n = poly.length;
    for (let y = 0; y < h; y++) {
      const yc = y + 0.5; let mn = Infinity, mx = -Infinity;
      for (let i = 0; i < n; i++) {
        const a = poly[i], b = poly[(i + 1) % n];
        if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) { const x = a[0] + (yc - a[1]) * (b[0] - a[0]) / (b[1] - a[1]); if (x < mn) mn = x; if (x > mx) mx = x; }
      }
      if (mx >= mn) for (let x = Math.max(0, Math.ceil(mn)); x <= Math.min(w - 1, Math.floor(mx)); x++) mask[y*w+x] = 1;
    }
  }
  // The main image region (scan cone / 3D render): grown convex hull of the big bright blobs.
  function findCone(g, w, h, mean) {
    const n = w * h, mask = new Uint8Array(n);
    if (mean > 120) return mask;
    const r = Math.max(4, Math.round(Math.max(w, h) / 70));
    const blur = boxBlur(g, w, h, r), content = new Uint8Array(n);
    // v6.1: a phone filming a screen sees dark grey, not black: measure the background and threshold above it
    const smp = []; for (let i = 0; i < n; i += 13) smp.push(blur[i]); smp.sort((a, b) => a - b);
    const thr = Math.max(28, smp[Math.floor(smp.length * 0.3)] + 18);
    for (let i = 0; i < n; i++) content[i] = blur[i] > thr ? 1 : 0;
    const comps = components(content, w, h);
    const maxA = Math.max(0, ...comps.map(cc => cc.area));
    const big = comps.filter(cc => cc.area > n * 0.02 && (cc.area === maxA || (cc.area >= maxA * 0.05 && (cc.x1 - cc.x0) > w * 0.1 && (cc.y1 - cc.y0) > h * 0.15)));
    const pts = [];
    for (const cc of big) {
      const mn = new Map(), mx = new Map();
      for (const p of cc.pix) { const yy = (p / w) | 0, xx = p % w; if (!mn.has(yy) || xx < mn.get(yy)) mn.set(yy, xx); if (!mx.has(yy) || xx > mx.get(yy)) mx.set(yy, xx); }
      for (const [yy, xx] of mn) pts.push([xx, yy]); for (const [yy, xx] of mx) pts.push([xx, yy]);
    }
    let hull = convexHull(pts);
    if (hull.length >= 3) {
      const cx = hull.reduce((a, p) => a + p[0], 0) / hull.length, cy = hull.reduce((a, p) => a + p[1], 0) / hull.length, grow = r * 1.5;
      hull = hull.map(([a, b]) => { const dx = a - cx, dy = b - cy, L = Math.hypot(dx, dy) || 1; return [a + dx / L * grow, b + dy / L * grow]; });
      fillPolygon(hull, w, h, mask);
    }
    return mask;
  }
  // Non-OCR fallback: small bright, high-contrast marks outside the scan region. Boxes are in source pixels.
  function heuristic(g, w, h, S, coneMask, mean) {
    const n = w * h; if (mean > 120) return [];
    const bright = new Uint8Array(n);
    for (let yy = 1; yy < h - 1; yy++) for (let xx = 1; xx < w - 1; xx++) {
      const i = yy * w + xx; if (coneMask[i] || g[i] < 150) continue;
      let mn = 255; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) mn = Math.min(mn, g[i + dy*w + dx]);
      if (g[i] - mn > 70) bright[i] = 1;
    }
    const rx = Math.max(2, Math.round(w / 140)), joined = new Uint8Array(n);
    for (let yy = 0; yy < h; yy++) { let last = -1e9;
      for (let xx = 0; xx < w; xx++) if (bright[yy*w+xx]) { if (xx - last <= rx * 2) for (let k = last + 1; k < xx; k++) joined[yy*w+k] = 1; joined[yy*w+xx] = 1; last = xx; } }
    const out = [];
    for (const cc of components(joined, w, h)) {
      const bw = cc.x1 - cc.x0 + 1, bh = cc.y1 - cc.y0 + 1;
      if (bh < 3 || bw < 4 || bh > h * 0.09 || bw > w * 0.7 || cc.area < 10) continue;
      let raw = 0; for (const p of cc.pix) raw += bright[p];
      if (bw * bh > 2000 && raw / (bw * bh) < 0.06) continue;
      out.push({x: cc.x0 / S, y: cc.y0 / S, w: bw / S, h: bh / S, text: 'text-like mark', conf: null, src: 'heur'});
    }
    return out;
  }
  // v6.1: text-like regions found from edges alone (no OCR needed): dense, short-stroked, line-shaped edge clusters outside
  // the scan region. Catches small, grey, blurred or noisy text that the reader can't read. Boxes are in source pixels.
  function textBlobs(g, w, h, S, coneMask) {
    const n = w * h, e = new Uint8Array(n);
    // keep away from the scan's own border (its edge is not text)
    const near = new Uint8Array(n), rr = 3;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (coneMask[y*w+x]) for (let dy = -rr; dy <= rr; dy++) { const yy = y + dy; if (yy < 0 || yy >= h) continue; for (let dx = -rr; dx <= rr; dx++) { const xx = x + dx; if (xx >= 0 && xx < w) near[yy*w+xx] = 1; } }
    // noise level from the median gradient, so phone grain does not count as text
    const gs = []; for (let i = w + 1; i < n - w - 1; i += 17) gs.push(Math.abs(g[i+1] - g[i-1]) + Math.abs(g[i+w] - g[i-w])); gs.sort((a, b) => a - b);
    const E = Math.max(34, (gs[Math.floor(gs.length * 0.5)] || 0) * 3 + 14);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x; if (near[i]) continue;
      if (Math.abs(g[i+1] - g[i-1]) + Math.abs(g[i+w] - g[i-w]) > E) e[i] = 1;
    }
    const rx = Math.max(3, Math.round(w / 160)), joined = new Uint8Array(n);
    for (let y = 0; y < h; y++) { let last = -1e9;
      for (let x = 0; x < w; x++) if (e[y*w+x]) { if (x - last <= rx) for (let k = last + 1; k < x; k++) joined[y*w+k] = 1; joined[y*w+x] = 1; last = x; } }
    const out = [];
    for (const cc of components(joined, w, h)) {
      const bw = cc.x1 - cc.x0 + 1, bh = cc.y1 - cc.y0 + 1;
      if (bh < 3 || bh > h * 0.07 || bw < Math.max(5, bh * 1.2) || bw > w * 0.6) continue;
      let ed = 0, rows = 0; for (const p of cc.pix) ed += e[p];
      const dens = ed / (bw * bh); if (dens < 0.12 || dens > 0.85) continue;          // text strokes, not a filled shape or a single line
      for (let y = cc.y0; y <= cc.y1; y++) { let any = 0; for (let x = cc.x0; x <= cc.x1; x++) if (e[y*w+x]) { any = 1; break; } rows += any; }
      if (rows < 3) continue;                                                            // a thin line (ticks, rules) is not text
      out.push({x: cc.x0 / S, y: cc.y0 / S, w: bw / S, h: bh / S, text: 'unread text', conf: null, src: 'heur', blob: true});
    }
    return out;
  }
  // d = RGBA pixels of the image already scaled to w x h (S = that scale vs the source)
  function analyse(d, w, h, S, opts) {
    const n = w * h, g = new Uint8Array(n); let mean = 0;
    for (let i = 0; i < n; i++) { const v = Math.max(d[i*4], d[i*4+1], d[i*4+2]); g[i] = v; mean += v; }
    mean /= n;
    const mask = findCone(g, w, h, mean);
    const res = {cone: {w, h, S, mask, mean}, heur: heuristic(g, w, h, S, mask, mean)};
    if (opts && opts.blobs && mean <= 120) res.blobs = textBlobs(g, w, h, S, mask);
    return res;
  }
  // OCR preprocessing, in place. 'bright': keep only bright pixels (white/yellow/green overlay text) as black-on-white.
  // 'grey': plain inversion. Light images (photos of paper / light UIs) are handled the other way round.
  // v6.1 modes for small white-on-black text: 'adapt' (brighter than its neighbourhood -> black on white, handles grey
  // text on grey screens), 'stretch' (contrast stretch, then invert) and 'plain' (contrast stretch, not inverted).
  function thresholdForOcr(d, mode, T, w, h) {
    if ((mode === 'localW' || mode === 'localD') && w && h) {   // v15: local contrast on luma, one polarity per pass (localW: light text on a dark or
      // coloured background, e.g. white on a blue GE screen; localD: dark text on a light page). A pixel is ink when it is brighter (W) or darker (D)
      // than its neighbourhood by more than C, whatever the background colour, glare or vignetting of a phone photo of a monitor.
      const n = w * h, g = new Float32Array(n);
      for (let i = 0; i < n; i++) { const j = i * 4; g[i] = 0.299 * d[j] + 0.587 * d[j+1] + 0.114 * d[j+2]; }
      const bl = boxBlur(g, w, h, Math.max(10, Math.round(Math.max(w, h) / 90))), C = T || 18;
      for (let i = 0; i < n; i++) { const j = i * 4, df = mode === 'localW' ? g[i] - bl[i] : bl[i] - g[i], o = df > C ? 0 : 255; d[j] = d[j+1] = d[j+2] = o; }
      return;
    }
    let sum = 0; for (let i = 0; i < d.length; i += 64) sum += Math.max(d[i], d[i+1], d[i+2]);
    const light = sum / (d.length / 64) > 140;
    if ((mode === 'adapt' || mode === 'stretch' || mode === 'plain') && w && h) {
      const n = w * h, g = new Uint8Array(n);
      for (let i = 0; i < n; i++) { const j = i * 4; g[i] = light ? 255 - Math.min(d[j], d[j+1], d[j+2]) : Math.max(d[j], d[j+1], d[j+2]); }
      let o;
      if (mode === 'adapt') {
        const bl = boxBlur(g, w, h, Math.max(6, Math.round(Math.min(w, h) / 60))), C = T || 22; o = new Uint8Array(n);
        for (let i = 0; i < n; i++) o[i] = g[i] - bl[i] > C && g[i] > 70 ? 0 : 255;
      } else {
        const s = []; for (let i = 0; i < n; i += 29) s.push(g[i]); s.sort((a, b) => a - b);
        const lo = s[Math.floor(s.length * 0.05)], hi = Math.max(lo + 1, s[Math.floor(s.length * 0.997)]); o = new Uint8Array(n);
        for (let i = 0; i < n; i++) { let v = (g[i] - lo) * 255 / (hi - lo); v = v < 0 ? 0 : v > 255 ? 255 : v; o[i] = mode === 'plain' ? v : 255 - v; }
      }
      for (let i = 0; i < n; i++) { const j = i * 4; d[j] = d[j+1] = d[j+2] = o[i]; }
      return;
    }
    for (let i = 0; i < d.length; i += 4) {
      let v = Math.max(d[i], d[i+1], d[i+2]);
      if (light) v = 255 - Math.min(d[i], d[i+1], d[i+2]);
      const o = mode === 'bright' ? (v >= T ? 0 : 255) : 255 - v;
      d[i] = d[i+1] = d[i+2] = o;
    }
  }
  // v15: a form field box ('Name [Martini, Giancarlo]', 'Pat ID [EXETP...]') to the right of an identity label. g: luma of a crop, lab: the label's
  // box in crop pixels. Traces the box's top and bottom borders (light or dark lines, or the edge of a filled box), following a slight tilt
  // (phone photo of a monitor). Returns {x, y, w, h} in crop pixels, or null.
  function findFieldBox(g, w, h, lab) {
    const lh = Math.max(6, lab.h), cy = lab.y + lab.h / 2, x0 = Math.round(lab.x + lab.w);
    const S = new Float32Array(w * h);
    for (let y = 2; y < h - 2; y++) for (let x = 0; x < w; x++) { const i = y * w + x; S[i] = Math.abs(g[i - w] + g[i - 2 * w] - g[i + w] - g[i + 2 * w]) / 2; }
    let mx = 0; for (let i = 0; i < S.length; i += 7) if (S[i] > mx) mx = S[i];
    const T = Math.max(10, Math.min(28, mx * 0.22)), gapMax = Math.max(3, Math.round(lh * 0.35));
    const trace = (sx, sy) => {
      const pts = [];
      for (const dir of [1, -1]) {
        let y = sy, miss = 0;
        for (let x = sx + (dir < 0 ? -1 : 0); x >= 0 && x < w; x += dir) {
          let by = y, bv = -1; for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 2 || yy >= h - 2) continue; const v = S[yy * w + x]; if (v > bv) { bv = v; by = yy; } }
          if (bv > T) { y = by; miss = 0; pts.push([x, y]); } else if (++miss > gapMax) break;
        }
      }
      if (!pts.length) return null;
      let a = w, b = -1, sy2 = 0; for (const [x, y] of pts) { if (x < a) a = x; if (x > b) b = x; sy2 += y; }
      let ya = h, yb = 0; for (const [, y] of pts) { if (y < ya) ya = y; if (y > yb) yb = y; }
      return {x0: a, x1: b, y: sy2 / pts.length, ya, yb, len: b - a};
    };
    const lines = [];
    for (const f of [0.3, 0.8, 1.5, 2.5, 4]) {
      const sx = Math.min(w - 1, Math.round(x0 + f * lh));
      for (let y = 3; y < h - 3; y++) {
        const v = S[y * w + sx]; if (v <= T || v < S[(y - 1) * w + sx] || v < S[(y + 1) * w + sx]) continue;
        if (Math.abs(y - cy) < lh * 0.3 || Math.abs(y - cy) > lh * 2.4) continue;
        if (lines.some(L => sx >= L.x0 && sx <= L.x1 && Math.abs(L.y - y) <= 2)) continue;
        const L = trace(sx, y); if (L && L.len >= lh * 3) lines.push(L);
      }
    }
    let best = null;
    for (const t of lines) for (const b of lines) {
      if (!(t.y < cy - lh * 0.25 && b.y > cy + lh * 0.25)) continue;
      const sep = b.y - t.y; if (sep < lh * 0.8 || sep > lh * 3.6) continue;
      const a = Math.max(t.x0, b.x0), e = Math.min(t.x1, b.x1), ov = e - a; if (ov < lh * 3 || ov < 0.7 * Math.min(t.len, b.len)) continue;
      if (a > x0 + lh * 6 || e < x0) continue;
      const score = ov - Math.max(0, a - x0) * 0.5;
      if (!best || score > best.score) best = {score, x: Math.min(t.x0, b.x0), y: Math.min(t.ya, t.y), x1: Math.max(t.x1, b.x1), y1: Math.max(b.yb, b.y)};
    }
    return best ? {x: best.x, y: best.y, w: best.x1 - best.x, h: best.y1 - best.y} : null;
  }
  // v16: the full ink extent of one line of text around a box that covers part of it. g: luma of a strip (w x h); o = {bx0, bx1: the text's
  // known columns; by0, by1: its rows; lim0, lim1: never past these columns (kept text, picture edge); lh: text height; maxExt: give up when
  // ink runs on further than this (scan grain, not text)}. Walks out column by column while there is ink on the text band, across letter and
  // word gaps, and stops at clean background (a gap of gapK x lh), a cell divider (a line much taller than the text) or a limit.
  // Returns {x0, x1, y0, y1} (ink extent, strip coordinates) or null when the text itself does not stand out from its background.
  function inkExtent(g, w, h, o) {
    const lh = Math.max(4, o.lh), by0 = Math.max(0, Math.floor(o.by0)), by1 = Math.min(h, Math.ceil(o.by1));
    const bx0 = Math.max(0, Math.floor(o.bx0)), bx1 = Math.min(w, Math.ceil(o.bx1)), lim0 = Math.max(0, Math.floor(o.lim0 == null ? 0 : o.lim0)), lim1 = Math.min(w, Math.ceil(o.lim1 == null ? w : o.lim1));
    if (by1 - by0 < 3 || bx1 - bx0 < 2) return null;
    // background: median luma of the strip's rows above and below the text band (the band itself can be mostly letters); text contrast:
    // 95th percentile of |luma - bg| inside the box
    const hist = new Uint32Array(256); let n = 0;
    for (let y = 0; y < h; y++) { if (y >= by0 && y < by1) continue; for (let x = 0; x < w; x++) { hist[Math.max(0, Math.min(255, g[y * w + x] | 0))]++; n++; } }
    if (n < w) for (let y = by0; y < by1; y++) for (let x = 0; x < w; x++) { hist[Math.max(0, Math.min(255, g[y * w + x] | 0))]++; n++; }
    let acc = 0, bg = 0; for (; bg < 256; bg++) { acc += hist[bg]; if (acc >= n / 2) break; }
    const dh = new Uint32Array(256); let m = 0;
    for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) { dh[Math.min(255, Math.abs(g[y * w + x] - bg) | 0)]++; m++; }
    let tc = 255; acc = 0; for (let v = 255; v >= 0; v--) { acc += dh[v]; if (acc >= m * 0.05) { tc = v; break; } }
    if (tc < (o.minContrast || 40)) return null;
    const T = Math.max(30, tc * 0.42), ink = (x, y) => Math.abs(g[y * w + x] - bg) > T;
    const need = Math.max(1, Math.round((by1 - by0) * 0.06));
    const colInk = x => { let c = 0; for (let y = by0; y < by1; y++) if (ink(x, y) && ++c >= need) return true; return false; };
    const ty0 = Math.max(0, Math.round(by0 - lh * 0.9)), ty1 = Math.min(h, Math.round(by1 + lh * 0.9));
    const divider = x => { if (ty1 - ty0 < (by1 - by0) * 1.6) return false; let c = 0; for (let y = ty0; y < ty1; y++) if (ink(x, y)) c++; return c >= 0.85 * (ty1 - ty0); };
    const gapStop = Math.max(3, Math.round(lh * (o.gapK || 0.75))), maxExt = Math.max(lh, o.maxExt || 12 * lh);
    const walk = (start, dir, lim) => {
      let last = start, x = start + dir;
      for (; dir > 0 ? x < lim : x >= lim; x += dir) {
        if (Math.abs(x - start) > maxExt) return null;               // runaway: grain or a picture, not a word
        if (divider(x)) break;
        if (colInk(x)) last = x; else if (Math.abs(x - last) > gapStop) break;
      }
      return last;
    };
    const r = walk(bx1 - 1, 1, lim1), l = walk(bx0, -1, lim0);
    if (r == null || l == null) return {x0: bx0, x1: bx1, y0: by0, y1: by1, runaway: true};
    // rows: ascenders / descenders that the OCR box cut off, contiguous with the band, at most 0.6 x lh each way
    const rowInk = y => { for (let x = l; x <= r; x++) if (ink(x, y)) return true; return false; };
    let y0 = by0, y1 = by1; const vmax = Math.round(lh * 0.6);
    while (y0 > 0 && by0 - y0 < vmax && rowInk(y0 - 1)) y0--;
    while (y1 < h && y1 - by1 < vmax && rowInk(y1)) y1++;
    return {x0: l, x1: r + 1, y0, y1, bg, T};
  }
  root.PixelCore = {analyse, thresholdForOcr, textBlobs, findFieldBox, inkExtent};
})(typeof self !== 'undefined' ? self : this);
