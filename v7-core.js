/* Scan Anonymiser v7 core: pure helpers with no DOM, shared by the page and the node tests.
   - dicomTerms / matchTagTerms: turn a DICOM file's own patient tags into search terms and find them in OCR words (allowing OCR slips)
   - autoCrop: the scan's own rectangle (sector + nearby readouts + calipers), never cutting a kept measurement or label
   - fitAspect: social sizes (pad with black, never stretch)
   - gifPlan: frame rate, size and palette for a small GIF
   Nothing here is stored or sent anywhere. */
(function (root) {
  'use strict';
  const N = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const toLetters = s => s.replace(/0/g, 'O').replace(/1/g, 'I').replace(/5/g, 'S').replace(/8/g, 'B').replace(/6/g, 'G');
  const toDigits = s => s.replace(/[OQD]/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/G/g, '6');
  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({length: b.length + 1}, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let best = i;
      for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j-1] + 1, prev[j-1] + (a[i-1] === b[j-1] ? 0 : 1)); if (cur[j] < best) best = cur[j]; }
      if (best > max) return max + 1; prev = cur;
    }
    return prev[b.length];
  }
  // ---------- 1. terms from the DICOM tags ----------
  const HONORIFIC = new Set(['DR', 'MR', 'MRS', 'MS', 'MISS', 'PROF', 'JR', 'SR', 'II', 'III', 'IV', 'MD', 'DO', 'PHD', 'MBCHB', 'FRCR', 'BABY', 'OF']);
  const GENERIC_PLACE = new Set(['HOSPITAL', 'HOSP', 'CLINIC', 'CENTRE', 'CENTER', 'MEDICAL', 'TEACHING', 'GENERAL', 'UNIVERSITY', 'HEALTH', 'THE', 'AND', 'DEPARTMENT', 'DEPT', 'RADIOLOGY',
    'IMAGING', 'DIAGNOSTIC', 'DIAGNOSTICS', 'SERVICES', 'SERVICE', 'INSTITUTE', 'REGIONAL', 'DISTRICT', 'MUNICIPAL', 'COUNTY', 'NATIONAL', 'INTERNATIONAL', 'SPECIALIST', 'CARE',
    'MATERNITY', 'WOMENS', 'CHILDRENS', 'ULTRASOUND', 'SCAN', 'SCANS', 'POLYCLINIC', 'INFIRMARY', 'TRUST', 'NHS', 'LTD', 'INC', 'GROUP', 'UNIT', 'WARD', 'ROYAL', 'SAINT', 'ST', 'FOR']);
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const MONTHS_LONG = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
  function dateVariants(da) {
    const m = String(da || '').replace(/[^0-9]/g, '').match(/^(\d{4})(\d{2})(\d{2})/); if (!m) return [];
    const [, Y, M, D] = m, y = Y.slice(2), mi = +M - 1; if (mi < 0 || mi > 11) return [];
    const d1 = String(+D), m1 = String(+M), mon = MONTHS[mi], monL = MONTHS_LONG[mi];
    const v = new Set([Y+M+D, D+M+Y, M+D+Y, D+M+y, M+D+y, y+M+D, d1+m1+Y, m1+d1+Y, D+mon+Y, d1+mon+Y, D+mon+y, mon+D+Y, mon+d1+Y, D+monL+Y, d1+monL+Y, monL+d1+Y, monL+D+Y]);
    return [...v].filter(s => s.length >= 6);
  }
  function nameParts(pn) {   // 'MENSAH^AKOSUA^A^DR' -> MENSAH, AKOSUA (initials and titles are not searched on their own)
    return String(pn || '').split(/[\^\s,=]+/).map(N).filter(p => p.length >= 2 && !HONORIFIC.has(p) && /[A-Z]/.test(p));
  }
  function dicomTerms(tags) {
    const T = [], add = (kind, text, src, extra) => { const n = N(text); if (n && !T.some(t => t.norm === n && t.kind === kind)) T.push({kind, norm: n, src, ...extra}); };
    const people = [['PatientName', tags.PatientName], ['ReferringPhysicianName', tags.ReferringPhysicianName], ['PerformingPhysicianName', tags.PerformingPhysicianName], ['OperatorsName', tags.OperatorsName], ['PatientMotherBirthName', tags.PatientMotherBirthName]];
    for (const [src, v] of people) for (const one of String(v || '').split('\\')) {
      const parts = nameParts(one); if (!parts.length) continue;
      for (const p of parts) add('NAME', p, src);
      if (parts.length > 1) { add('NAME', parts.join(''), src); add('NAME', parts.slice().reverse().join(''), src); }
    }
    for (const [src, v] of [['PatientID', tags.PatientID], ['AccessionNumber', tags.AccessionNumber], ['OtherPatientIDs', tags.OtherPatientIDs], ['StudyID', tags.StudyID]])
      for (const one of String(v || '').split('\\')) { const n = N(one); if (n.length >= 4 || (n.length >= 3 && /\d/.test(n) && src !== 'StudyID')) add('ID', n, src); }
    for (const [src, v] of [['PatientBirthDate', tags.PatientBirthDate], ['StudyDate', tags.StudyDate], ['SeriesDate', tags.SeriesDate], ['AcquisitionDate', tags.AcquisitionDate], ['ContentDate', tags.ContentDate]])
      for (const s of dateVariants(v)) add('DATE', s, src);
    for (const [src, v] of [['InstitutionName', tags.InstitutionName], ['InstitutionalDepartmentName', tags.InstitutionalDepartmentName]]) {   /* v10: StationName is the scanner's own name (e.g. VOLUSON-E10), not a clinic, so it is not searched for */
      const words = String(v || '').split(/[\s,\-\/\^]+/).map(N).filter(Boolean); if (!words.length) continue;
      const set = words.filter(w => w.length >= 2);
      add('FACILITY', words.join(''), src, {words: set});
      for (const w of words) if (w.length >= 4 && !GENERIC_PLACE.has(w)) add('FACILITY', w, src, {words: set, part: true});
    }
    return T;
  }
  // does one OCR token (normalised) match a term, allowing the usual OCR slips?
  function tokenMatch(w, t) {
    if (!w || !t) return false;
    if (w === t) return true;
    const digitsTerm = /^\d+$/.test(t);
    if (digitsTerm) {
      const d = toDigits(w); if (d === t) return true;
      if (t.length >= 6 && d.includes(t)) return true;
      if (t.length >= 6 && /^\d+$/.test(d) && lev(d, t, 1) <= 1) return true;
      return false;
    }
    const hasDigit = /\d/.test(t);
    const a = hasDigit ? w : toLetters(w);
    if (a === t) return true;
    if (t.length >= 4 && a.includes(t)) return true;                              // glued: MENSAH^AKOSUA, NAME:MENSAH
    const m = t.length >= 9 ? 2 : t.length >= 5 ? 1 : 0;
    if (m && lev(a, t, m) <= m) return true;
    if (hasDigit && t.length >= 6) { const d = toDigits(w); if (lev(d, toDigits(t), 1) <= 1) return true; }
    return false;
  }
  function linesOf(words) {
    const ws = words.map((w, i) => ({...w, _k: i})).sort((a, b) => (a.y + a.h / 2) - (b.y + b.h / 2));
    const lines = [];
    for (const w of ws) {
      const cy = w.y + w.h / 2, L = lines.find(l => Math.abs(l.cy - cy) < Math.max(l.h, w.h) * 0.6);
      if (L) { L.ws.push(w); L.h = Math.max(L.h, w.h); } else lines.push({cy, h: w.h, ws: [w]});
    }
    for (const l of lines) l.ws.sort((a, b) => a.x - b.x);
    return lines;
  }
  const union = ws => { const x = Math.min(...ws.map(w => w.x)), y = Math.min(...ws.map(w => w.y)); return {x, y, w: Math.max(...ws.map(w => w.x + w.w)) - x, h: Math.max(...ws.map(w => w.y + w.h)) - y}; };
  // words: [{x,y,w,h,text,conf}] in image pixels. isProtected(text) -> true for measurements and keep-dictionary labels (never redacted).
  // v13: OCR sometimes reads only the start of a long surname over speckle ('MENS' for MENSAH): accept a clear prefix of a name tag
  const cutName = (s, t, n) => n === 1 && t.kind === 'NAME' && /^[A-Z]{4,}$/.test(s) && t.norm.length >= 6 && s.length >= 0.6 * t.norm.length && s.length < t.norm.length && t.norm.startsWith(s);
  function matchTagTerms(words, terms, isProtected) {
    if (!terms || !terms.length || !words.length) return [];
    const prot = isProtected || (() => false), out = [], used = new Set();
    for (const line of linesOf(words)) {
      const ws = line.ws;
      for (let i = 0; i < ws.length; i++) {
        for (let n = 3; n >= 1; n--) {         // up to 3 neighbouring words: '14 May 1990', 'MENSAH AKOSUA'
          if (i + n > ws.length) continue;
          const run = ws.slice(i, i + n);
          if (run.some(w => used.has(w._k))) continue;
          if (n > 1 && run.some((w, k) => k && w.x - (run[k-1].x + run[k-1].w) > Math.max(w.h, run[k-1].h) * 2.5)) continue;
          if (n === 1 && prot(run[0].text)) continue;
          const s = N(run.map(w => w.text).join(''));
          if (s.length < 2) continue;
          const hit = terms.find(t => (n === 1 || t.norm.length >= 5) && (t.norm.length >= 3 || /^[A-Z]{2}$/.test(s)) && (tokenMatch(s, t.norm) || cutName(s, t, n)) && (n === 1 || !tokenMatch(N(run.slice(1).map(w => w.text).join('')), t.norm) || t.kind === 'DATE'));
          if (!hit) continue;
          let a = i, b = i + n - 1;
          if (hit.kind === 'FACILITY' && hit.words) {   // spread over the rest of the clinic's name on the same line
            const inName = w => { const z = toLetters(N(w.text)); return hit.words.some(q => q === z || (q.length >= 5 && lev(z, q, 1) <= 1)); };
            while (a > 0 && inName(ws[a-1]) && !used.has(ws[a-1]._k)) a--;
            while (b < ws.length - 1 && inName(ws[b+1]) && !used.has(ws[b+1]._k)) b++;
          }
          const span = ws.slice(a, b + 1); span.forEach(w => used.add(w._k));
          const u = union(span); if (n === 1 && !tokenMatch(s, hit.norm) && cutName(s, hit, n)) u.w *= hit.norm.length / s.length;   // v13: the read lost the end of the name, so the box covers the rest
          out.push({...u, text: span.map(w => w.text).join(' '), redact: true, strong: true, cls: hit.kind, cat: hit.kind === 'FACILITY' ? 'clinic' : /^(ReferringPhysicianName|PerformingPhysicianName|OperatorsName)$/.test(hit.src) ? 'sonographer' : 'patient', why: 'dicom-tag', tag: hit.src, conf: Math.max(...span.map(w => w.conf || 0))});
          break;
        }
      }
    }
    return out;
  }
  // ---------- 3. auto-crop ----------
  // cone: {w, h, S, mask} at scale S of the W x H picture. keep: kept measurement/label rects in pixels. marks: caliper/colour rects in pixels.
  // content: fallback rect (non-black area) for pictures with no scan sector. Returns {rect (0..1), why} or {rect: null, why}.
  function coneBox(cone) {
    if (!cone || !cone.mask) return null;
    const {w, h, mask} = cone, rows = new Uint32Array(h), cols = new Uint32Array(w); let n = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) { rows[y]++; cols[x]++; n++; }
    if (n < w * h * 0.04) return null;
    const minRun = (a, lim) => { let lo = 0, hi = a.length - 1; while (lo < a.length && a[lo] < lim) lo++; while (hi > lo && a[hi] < lim) hi--; return [lo, hi]; };
    const [y0, y1] = minRun(rows, Math.max(1, w * 0.004)), [x0, x1] = minRun(cols, Math.max(1, h * 0.004));
    if (y1 <= y0 || x1 <= x0) return null;
    return {x: x0 / cone.S, y: y0 / cone.S, w: (x1 - x0 + 1) / cone.S, h: (y1 - y0 + 1) / cone.S};
  }
  const inter = (a, b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w > 0 && h > 0 ? w * h : 0; };
  const contains = (o, r) => r.x >= o.x - 0.5 && r.y >= o.y - 0.5 && r.x + r.w <= o.x + o.w + 0.5 && r.y + r.h <= o.y + o.h + 0.5;
  function grow(r, p, W, H) { const x = Math.max(0, r.x - p), y = Math.max(0, r.y - p); return {x, y, w: Math.min(W, r.x + r.w + p) - x, h: Math.min(H, r.y + r.h + p) - y}; }
  function autoCrop(o) {
    const {W, H} = o, keep = o.keep || [], marks = o.marks || [];
    let base = coneBox(o.cone), why = 'scan';
    if (o.texture && (!base || base.w * base.h > W * H * 0.8)) base = o.texture;   // grey menu panels joined the bright 'cone': use the speckle texture instead
    if (!base) { base = o.content || null; why = 'content'; }
    if (!base) return {rect: null, why: 'no-scan'};
    const near = grow(base, Math.min(W, H) * 0.1, W, H);
    let r = {...base};
    const take = q => { const x = Math.min(r.x, q.x), y = Math.min(r.y, q.y); r = {x, y, w: Math.max(r.x + r.w, q.x + q.w) - x, h: Math.max(r.y + r.h, q.y + q.h) - y}; };
    for (const m of marks) if (inter(m, near) > 0) take(m);                    // calipers and coloured marks on or beside the scan
    for (const k of keep) if (inter(k, near) > 0) take(k);                      // readouts in or beside the scan
    r = grow(r, Math.max(4, Math.min(W, H) * 0.015), W, H);
    for (let it = 0; it < 6; it++) {                                            // never cut through a kept readout or label
      let changed = false;
      for (const k of keep) if (inter(k, r) > 0 && !contains(r, k)) { take(grow(k, 3, W, H)); changed = true; }
      if (!changed) break;
    }
    if (r.w * r.h > W * H * 0.94) return {rect: null, why: 'already-tight'};
    if (r.w < W * 0.1 || r.h < H * 0.1) return {rect: null, why: 'too-small'};
    return {rect: {x: r.x / W, y: r.y / H, w: r.w / W, h: r.h / H}, why};
  }
  // the scan itself by its speckle texture: flat grey menu panels (which a brightness threshold mistakes for the scan) have none
  function textureBox(g, w, h, S) {
    const n = w * h, e = new Float32Array(n);
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) { const i = y * w + x; e[i] = Math.abs(g[i] - g[i + 1]) + Math.abs(g[i] - g[i + w]); }
    const r = Math.max(3, Math.round(Math.max(w, h) / 120)), I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += e[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; } }
    const m = new Uint8Array(n), t = new Float32Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      t[y * w + x] = (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
    }
    const smp = []; for (let i = 0; i < n; i += 7) smp.push(t[i]); smp.sort((a, b) => a - b);
    const thr = Math.max(14, smp[Math.floor(smp.length * 0.25)] * 2 + 6);   // above the camera noise of the background
    for (let i = 0; i < n; i++) m[i] = t[i] > thr ? 1 : 0;
    const seen = new Uint8Array(n), comps = [];
    for (let i = 0; i < n; i++) {
      if (!m[i] || seen[i]) continue;
      let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, a = 0; const st = [i]; seen[i] = 1;
      while (st.length) { const j = st.pop(), x = j % w, y = (j / w) | 0; a++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (const k of [j - 1, j + 1, j - w, j + w]) if (k >= 0 && k < n && !seen[k] && m[k] && Math.abs((k % w) - x) <= 1) { seen[k] = 1; st.push(k); } }
      comps.push({a, x0, y0, x1, y1});
    }
    const top = Math.max(0, ...comps.map(c => c.a)); if (top < n * 0.04) return null;
    // a dark cyst can split the scan into pieces: join big pieces that touch the largest (a separate menu panel stays out)
    const big = comps.filter(c => c.a >= Math.max(top * 0.15, n * 0.01)).sort((a, b) => b.a - a.a), u = {...big[0]}, gap = Math.max(w, h) * 0.04;
    for (let grew = true; grew;) { grew = false;
      for (const c of big) { if (c.x0 >= u.x0 && c.x1 <= u.x1 && c.y0 >= u.y0 && c.y1 <= u.y1) continue;
        const dx = Math.max(0, c.x0 - u.x1, u.x0 - c.x1), dy = Math.max(0, c.y0 - u.y1, u.y0 - c.y1);
        if (dx <= gap && dy <= gap) { u.x0 = Math.min(u.x0, c.x0); u.y0 = Math.min(u.y0, c.y0); u.x1 = Math.max(u.x1, c.x1); u.y1 = Math.max(u.y1, c.y1); grew = true; } } }
    return {x: u.x0 / S, y: u.y0 / S, w: (u.x1 - u.x0 + 1) / S, h: (u.y1 - u.y0 + 1) / S};
  }
  // non-black content of a small greyscale picture (fallback when there is no sector): rows/cols with >2% pixels brighter than 24
  function contentBox(g, w, h, S) {
    const rows = new Uint32Array(h), cols = new Uint32Array(w);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (g[y * w + x] > 24) { rows[y]++; cols[x]++; }
    let y0 = 0, y1 = h - 1, x0 = 0, x1 = w - 1;
    while (y0 < h && rows[y0] < w * 0.02) y0++; while (y1 > y0 && rows[y1] < w * 0.02) y1--;
    while (x0 < w && cols[x0] < h * 0.02) x0++; while (x1 > x0 && cols[x1] < h * 0.02) x1--;
    if (y1 <= y0 || x1 <= x0) return null;
    return {x: x0 / S, y: y0 / S, w: (x1 - x0 + 1) / S, h: (y1 - y0 + 1) / S};
  }
  // clusters of saturated colour (yellow/green calipers, colour readouts) in a small RGBA picture -> rects in full-size pixels
  function colourMarks(d, w, h, S) {
    const m = new Uint8Array(w * h); let any = 0;
    for (let i = 0; i < w * h; i++) { const r = d[i*4], g = d[i*4+1], b = d[i*4+2], mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx > 110 && mx - mn > 70) { m[i] = 1; any++; } }
    if (!any) return [];
    const seen = new Uint8Array(w * h), out = [];
    for (let i = 0; i < w * h; i++) {
      if (!m[i] || seen[i]) continue;
      let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, n = 0; const st = [i]; seen[i] = 1;
      while (st.length) { const j = st.pop(), x = j % w, y = (j / w) | 0; n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const k = yy * w + xx; if (m[k] && !seen[k]) { seen[k] = 1; st.push(k); } } }
      if (n >= 3 && (x1 - x0) < w * 0.25 && (y1 - y0) < h * 0.25) out.push({x: x0 / S, y: y0 / S, w: (x1 - x0 + 1) / S, h: (y1 - y0 + 1) / S});
    }
    return out;
  }
  // ---------- 4. social sizes ----------
  const ASPECTS = {orig: null, '9:16': 9 / 16, '1:1': 1, '4:5': 4 / 5};
  function fitAspect(cw, ch, key) {
    const a = ASPECTS[key]; if (!a) return {W: cw, H: ch, ox: 0, oy: 0};
    let W, H; if (cw / ch > a) { W = cw; H = Math.round(cw / a); } else { H = ch; W = Math.round(ch * a); }
    return {W, H, ox: Math.floor((W - cw) / 2), oy: Math.floor((H - ch) / 2)};
  }
  // ---------- 4b. GIF plan: small files for short clips ----------
  const GIF_MAX_S = 15;
  function gifPlan(duration, W, H) {
    const side = duration <= 6 ? 480 : 360, s = Math.min(1, side / Math.max(W, H));
    return {fps: duration <= 8 ? 10 : 8, W: Math.max(2, Math.round(W * s)), H: Math.max(2, Math.round(H * s)), colours: 64};
  }
  root.ScanV7 = {dicomTerms, matchTagTerms, tokenMatch, dateVariants, nameParts, autoCrop, coneBox, contentBox, textureBox, colourMarks, fitAspect, ASPECTS, gifPlan, GIF_MAX_S, lev, N};
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
if (typeof module !== 'undefined' && module.exports) module.exports = (typeof self !== 'undefined' ? self : globalThis).ScanV7;
