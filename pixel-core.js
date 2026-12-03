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
    for (let i = 0; i < n; i++) content[i] = blur[i] > 28 ? 1 : 0;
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
  // d = RGBA pixels of the image already scaled to w x h (S = that scale vs the source)
  function analyse(d, w, h, S) {
    const n = w * h, g = new Uint8Array(n); let mean = 0;
    for (let i = 0; i < n; i++) { const v = Math.max(d[i*4], d[i*4+1], d[i*4+2]); g[i] = v; mean += v; }
    mean /= n;
    const mask = findCone(g, w, h, mean);
    return {cone: {w, h, S, mask, mean}, heur: heuristic(g, w, h, S, mask, mean)};
  }
  // OCR preprocessing, in place. 'bright': keep only bright pixels (white/yellow/green overlay text) as black-on-white.
  // 'grey': plain inversion. Light images (photos of paper / light UIs) are handled the other way round.
  function thresholdForOcr(d, mode, T) {
    let sum = 0; for (let i = 0; i < d.length; i += 64) sum += Math.max(d[i], d[i+1], d[i+2]);
    const light = sum / (d.length / 64) > 140;
    for (let i = 0; i < d.length; i += 4) {
      let v = Math.max(d[i], d[i+1], d[i+2]);
      if (light) v = 255 - Math.min(d[i], d[i+1], d[i+2]);
      const o = mode === 'bright' ? (v >= T ? 0 : 255) : 255 - v;
      d[i] = d[i+1] = d[i+2] = o;
    }
  }
  root.PixelCore = {analyse, thresholdForOcr};
})(typeof self !== 'undefined' ? self : this);
