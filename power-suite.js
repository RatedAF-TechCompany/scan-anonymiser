/* JustRemoveNames Power Suite v2.1 — 100% Client-Side, 100% Free & Unlocked
   Adds clean-room competitor-parity capabilities:
   1. Regex & Smart PII Pattern Presets (UK NHS, US SSN, Email, Phone, Postcode/ZIP, DOB, MRN, IBAN/Card)
   2. Redaction Exemption / Reason Code Labels (REDACTED, UK GDPR, HIPAA, PII, FOIA (b)(6))
   3. Bates Numbering & Case Stamp (CASE-0001) on PDFs & merged bundles
   4. Merge Multiple Clean PDFs into One (client-side via pdf-lib)
   5. Clone Mask to Batch (apply Image 1 redaction boxes across all images in a batch)
   6. PDF "Verify 0 Text Remaining" live pdf.js text-layer proof check
   7. Clinic Preset Export / Import (.jrn-preset.json)
*/
(() => {
  'use strict';

  const STORAGE_KEY = 'jrn_power_config_v1';
  const memFallback = new Map();

  function safeGet(k) {
    if (window.JRNPro && typeof window.JRNPro.safeGetItem === 'function') return window.JRNPro.safeGetItem(k);
    try { return localStorage.getItem(k); } catch { return memFallback.get(k) || null; }
  }
  function safeSet(k, v) {
    if (window.JRNPro && typeof window.JRNPro.safeSetItem === 'function') return window.JRNPro.safeSetItem(k, v);
    try { localStorage.setItem(k, v); return true; } catch { memFallback.set(k, v); return false; }
  }
  function escHtml(s) {
    if (window.JRNPro && typeof window.JRNPro.escapeHtml === 'function') return window.JRNPro.escapeHtml(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ---------- 1. Regex & Smart PII Pattern Presets ----------
  const REGEX_PRESETS = {
    nhs: {
      id: 'nhs',
      label: 'UK NHS Number',
      example: '485 777 3456',
      re: /\b\d{3}[\s-]?\d{3}[\s-]?\d{4}\b/g
    },
    ssn: {
      id: 'ssn',
      label: 'US SSN',
      example: '123-45-6789',
      re: /\b\d{3}-\d{2}-\d{4}\b/g
    },
    email: {
      id: 'email',
      label: 'Email Address',
      example: 'name@clinic.nhs.uk',
      re: /\b[A-Za-z0-9._%+'-]{1,64}@[A-Za-z0-9.-]{1,128}\.[A-Za-z]{2,12}\b/g
    },
    phone: {
      id: 'phone',
      label: 'Phone / Mobile',
      example: '+44 7700 900123',
      re: /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,5}\)?[\s.-]?)\d{3,4}[\s.-]?\d{3,4}\b/g
    },
    postcode: {
      id: 'postcode',
      label: 'UK Postcode / US ZIP',
      example: 'BS23 1AA / 90210',
      re: /\b(?:[A-Za-z]{1,2}\d[A-Za-z\d]?\s?\d[A-Za-z]{2}|\d{5}(?:-\d{4})?)\b/g
    },
    dob: {
      id: 'dob',
      label: 'Dates / DOB',
      example: '14/05/1991',
      re: /\b(?:\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|\d{4}-\d{2}-\d{2})\b/g
    },
    mrn: {
      id: 'mrn',
      label: 'MRN / Patient ID',
      example: 'MRN-884120',
      re: /\b(?:MRN|PID|PT|HOSP|ACC|PAT)[\s:#-]{0,3}[A-Z0-9]{4,14}\b/gi
    },
    iban: {
      id: 'iban',
      label: 'IBAN / Sort-Code / Card',
      example: '20-45-67 / GB29...',
      re: /\b(?:[A-Z]{2}\d{2}[A-Z0-9]{10,28}|\d{2}-\d{2}-\d{2}|\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4})\b/g
    }
  };

  // ---------- 2. Redaction Exemption / Reason Code Labels ----------
  const EXEMPTION_LABELS = [
    { id: '', label: 'None (clean box)' },
    { id: 'REDACTED', label: 'REDACTED' },
    { id: 'UK GDPR', label: 'UK GDPR' },
    { id: 'HIPAA', label: 'HIPAA' },
    { id: 'PII', label: 'PII' },
    { id: 'FOIA (b)(6)', label: 'FOIA (b)(6)' }
  ];

  const DEFAULT_CONFIG = {
    activeRegexPresets: [],
    exemptionLabel: '',
    batesEnabled: false,
    batesPrefix: 'CASE-',
    batesStart: 1,
    batesDigits: 4
  };

  function sanitizeConfig(raw) {
    const out = Object.assign({}, DEFAULT_CONFIG);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    if (Array.isArray(raw.activeRegexPresets)) {
      out.activeRegexPresets = raw.activeRegexPresets
        .filter(id => typeof id === 'string' && Object.prototype.hasOwnProperty.call(REGEX_PRESETS, id))
        .slice(0, 16);
    }
    if (typeof raw.exemptionLabel === 'string') {
      const allowed = new Set(EXEMPTION_LABELS.map(x => x.id));
      out.exemptionLabel = allowed.has(raw.exemptionLabel) ? raw.exemptionLabel : '';
    }
    out.batesEnabled = !!raw.batesEnabled;
    if (typeof raw.batesPrefix === 'string') {
      out.batesPrefix = raw.batesPrefix.replace(/[^A-Za-z0-9_\s-]/g, '').slice(0, 24) || 'CASE-';
    }
    const startNum = parseInt(raw.batesStart, 10);
    if (Number.isFinite(startNum)) out.batesStart = Math.max(1, Math.min(999999, startNum));
    const digNum = parseInt(raw.batesDigits, 10);
    if (Number.isFinite(digNum)) out.batesDigits = Math.max(3, Math.min(8, digNum));
    return out;
  }

  function loadConfig() {
    try {
      const raw = safeGet(STORAGE_KEY);
      if (!raw) return Object.assign({}, DEFAULT_CONFIG);
      return sanitizeConfig(JSON.parse(raw));
    } catch {
      return Object.assign({}, DEFAULT_CONFIG);
    }
  }

  let cfg = loadConfig();
  const listeners = new Set();

  function getConfig() {
    return Object.assign({}, cfg, { activeRegexPresets: cfg.activeRegexPresets.slice() });
  }

  function setConfig(patch) {
    cfg = sanitizeConfig(Object.assign({}, cfg, patch || {}));
    try { safeSet(STORAGE_KEY, JSON.stringify(cfg)); } catch {}
    listeners.forEach(fn => { try { fn(getConfig()); } catch {} });
    return getConfig();
  }

  function onChange(fn) {
    if (typeof fn === 'function') listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function toggleRegexPreset(id, forceState) {
    if (!Object.prototype.hasOwnProperty.call(REGEX_PRESETS, id)) return cfg.activeRegexPresets.slice();
    const set = new Set(cfg.activeRegexPresets);
    const next = typeof forceState === 'boolean' ? forceState : !set.has(id);
    if (next) set.add(id); else set.delete(id);
    setConfig({ activeRegexPresets: Array.from(set) });
    return cfg.activeRegexPresets.slice();
  }

  function matchRegexPresets(text, presetIds) {
    const s = String(text || '');
    if (!s || s.length > 50000) return [];
    const ids = Array.isArray(presetIds) ? presetIds : cfg.activeRegexPresets;
    const matches = [];
    for (const id of ids) {
      const spec = REGEX_PRESETS[id];
      if (!spec) continue;
      const re = new RegExp(spec.re.source, spec.re.flags);
      let m, guard = 0;
      while ((m = re.exec(s)) !== null && guard++ < 500) {
        if (!m[0]) { re.lastIndex++; continue; }
        matches.push({ preset: id, text: m[0], index: m.index, length: m[0].length });
      }
    }
    return matches;
  }

  // Hook into JRNPro.applyWatchlistsToDets so OCR scan detections honour active regex presets
  function hookProFunctions() {
    const P = window.JRNPro;
    if (!P || P._powerHooked) return;
    P._powerHooked = true;

    if (typeof P.applyWatchlistsToDets === 'function') {
      const origApply = P.applyWatchlistsToDets;
      P.applyWatchlistsToDets = function (dets, allText) {
        const res = origApply.call(this, dets, allText);
        if (Array.isArray(dets) && cfg.activeRegexPresets.length) {
          for (const d of dets) {
            if (!d || d.on) continue;
            const txt = String(d.text || d.t || '').trim();
            if (!txt) continue;
            if (matchRegexPresets(txt).length > 0) {
              d.on = true;
              d.reason = d.reason || 'regex-preset';
            }
          }
        }
        return res;
      };
    }

    if (typeof P.paintRedactionRect === 'function') {
      const origPaint = P.paintRedactionRect;
      P.paintRedactionRect = function (ctx, rx, ry, rw, rh, styleOverride) {
        const ret = origPaint.call(this, ctx, rx, ry, rw, rh, styleOverride);
        drawExemptionLabel(ctx, rx, ry, rw, rh, styleOverride);
        return ret;
      };
    }
  }

  function drawExemptionLabel(ctx, rx, ry, rw, rh, styleOverride, labelOverride) {
    const label = typeof labelOverride === 'string' ? labelOverride : cfg.exemptionLabel;
    if (!label || !ctx) return false;
    const x = Math.max(0, Math.floor(rx));
    const y = Math.max(0, Math.floor(ry));
    const w = Math.floor(rw);
    const h = Math.floor(rh);
    if (w < 28 || h < 12) return false;

    const proCfg = window.JRNPro && window.JRNPro.getConfig ? window.JRNPro.getConfig() : null;
    const style = styleOverride || (proCfg && proCfg.redactionStyle) || 'black';
    const isLightBg = style === 'cream';

    ctx.save();
    const fontSize = Math.max(9, Math.min(18, Math.floor(h * 0.56), Math.floor((w * 0.84) / Math.max(4, label.length * 0.62))));
    ctx.font = '800 ' + fontSize + 'px "Nunito Sans", -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (!isLightBg && (style === 'pixelate' || style === 'blur')) {
      ctx.fillStyle = 'rgba(10,10,10,0.68)';
      ctx.fillRect(x, y, w, h);
    }
    ctx.fillStyle = isLightBg ? '#0A0A0A' : '#FAF5EA';
    ctx.fillText(label, x + w / 2, y + h / 2, Math.max(16, w - 8));
    ctx.restore();
    return true;
  }

  // ---------- 3. Bates Numbering & Case Stamp ----------
  function formatBatesLabel(pageOffset) {
    const n = Math.max(1, cfg.batesStart + (pageOffset || 0));
    return cfg.batesPrefix + String(n).padStart(cfg.batesDigits, '0');
  }

  function stampBatesOnCanvas(ctx, w, h, pageOffset, forceEnable) {
    if (!ctx || (!cfg.batesEnabled && !forceEnable)) return null;
    const label = formatBatesLabel(pageOffset || 0);
    ctx.save();
    const fontSize = Math.max(13, Math.min(28, Math.round(Math.min(w, h) * 0.018)));
    ctx.font = '700 ' + fontSize + 'px "JetBrains Mono", ui-monospace, monospace';
    const tw = ctx.measureText(label).width;
    const padX = Math.round(fontSize * 0.65);
    const padY = Math.round(fontSize * 0.35);
    const boxW = tw + padX * 2;
    const boxH = fontSize + padY * 2;
    const margin = Math.max(14, Math.round(Math.min(w, h) * 0.018));
    const bx = Math.max(8, w - boxW - margin);
    const by = Math.max(8, h - boxH - margin);
    ctx.fillStyle = 'rgba(250, 245, 234, 0.94)';
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.strokeStyle = '#0A0A0A';
    ctx.lineWidth = Math.max(1, Math.round(fontSize * 0.08));
    ctx.strokeRect(bx, by, boxW, boxH);
    ctx.fillStyle = '#0A0A0A';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + padX, by + boxH / 2);
    ctx.restore();
    return label;
  }

  function loadLocalScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Failed to load ' + src));
      document.head.appendChild(s);
    });
  }
  async function ensurePdfLibs() {
    if (!window.PDFLib) await loadLocalScript('vendor/pdf/pdf-lib.min.js');
    if (!window.pdfjsLib) {
      await loadLocalScript('vendor/pdf/pdf.min.js');
      if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf/pdf.worker.min.js';
      }
    }
  }

  // ---------- 4. Merge Multiple Clean PDFs into One ----------
  async function mergeCleanPdfs(files, opts) {
    const pdfFiles = Array.from(files || []).filter(f => f && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '')));
    if (pdfFiles.length < 2) throw new Error('Select at least 2 PDF files to merge.');
    await ensurePdfLibs();
    if (!window.PDFLib || !window.PDFLib.PDFDocument) throw new Error('PDF engine is still loading.');

    const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    const merged = await PDFDocument.create();
    merged.setTitle('');
    merged.setAuthor('');
    merged.setSubject('');
    merged.setKeywords([]);
    merged.setProducer('');
    merged.setCreator('');

    const stampBates = !!(opts && typeof opts.bates === 'boolean' ? opts.bates : cfg.batesEnabled);
    let batesFont = null;
    if (stampBates) batesFont = await merged.embedFont(StandardFonts.HelveticaBold);

    let totalPages = 0;
    for (const f of pdfFiles) {
      const bytes = await f.arrayBuffer();
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const indices = src.getPageIndices();
      const copied = await merged.copyPages(src, indices);
      for (const page of copied) {
        if (stampBates && batesFont) {
          const label = formatBatesLabel(totalPages);
          const { width } = page.getSize();
          const fs = 10;
          const tw = batesFont.widthOfTextAtSize(label, fs);
          const bx = Math.max(12, width - tw - 24);
          page.drawRectangle({ x: bx - 6, y: 12, width: tw + 12, height: 18, color: rgb(0.98, 0.96, 0.92), borderColor: rgb(0.04, 0.04, 0.04), borderWidth: 0.75 });
          page.drawText(label, { x: bx, y: 17, size: fs, font: batesFont, color: rgb(0.04, 0.04, 0.04) });
        }
        merged.addPage(page);
        totalPages++;
      }
    }

    try {
      if (merged.context && merged.context.trailerInfo) delete merged.context.trailerInfo.Info;
    } catch {}

    const outBytes = await merged.save({ useObjectStreams: false, updateFieldAppearances: false });
    const blob = new Blob([outBytes], { type: 'application/pdf' });
    const dateStr = new Date().toISOString().slice(0, 10);
    const filename = 'justremovenames-merged-' + dateStr + '.pdf';
    if (window.JRNPro && window.JRNPro.recordHistory) {
      window.JRNPro.recordHistory('Merged Clean PDF (' + pdfFiles.length + ' files)', filename, blob.size);
    }
    return { blob, filename, pageCount: totalPages, sourceCount: pdfFiles.length };
  }

  // ---------- 5. Clone Mask to Batch (Image 1 boxes -> All Images) ----------
  function cloneMaskToBatch(imagesArg) {
    const imgs = Array.isArray(imagesArg)
      ? imagesArg
      : (window.JRNApp && window.JRNApp.state && Array.isArray(window.JRNApp.state.images) ? window.JRNApp.state.images : []);
    if (imgs.length < 2) {
      return { ok: false, reason: 'Need at least 2 images in the batch to clone a mask.', sourceBoxes: 0, updatedImages: 0, totalBoxesAdded: 0 };
    }
    const src = imgs[0];
    const sw = src.w || 1, sh = src.h || 1;
    const normBoxes = [];

    if (src.own && Array.isArray(src.own.boxes)) {
      for (const b of src.own.boxes) {
        if (b && b.w > 0 && b.h > 0) normBoxes.push({ x: b.x, y: b.y, w: b.w, h: b.h });
      }
    }
    if (Array.isArray(src.dets)) {
      for (const d of src.dets) {
        if (!d || !d.on) continue;
        const bx = d.x > 1 ? d.x / sw : d.x;
        const by = d.y > 1 ? d.y / sh : d.y;
        const bw = d.w > 1 ? d.w / sw : d.w;
        const bh = d.h > 1 ? d.h / sh : d.h;
        if (bw > 0 && bh > 0) normBoxes.push({ x: Math.max(0, bx), y: Math.max(0, by), w: Math.min(1, bw), h: Math.min(1, bh) });
      }
    }

    if (!normBoxes.length) {
      return { ok: false, reason: 'Image 1 has no active redaction boxes to clone.', sourceBoxes: 0, updatedImages: 0, totalBoxesAdded: 0 };
    }

    let updatedImages = 0;
    let totalBoxesAdded = 0;
    for (let i = 1; i < imgs.length; i++) {
      const target = imgs[i];
      if (!target) continue;
      if (!target.own) target.own = { bands: [], boxes: [] };
      if (!Array.isArray(target.own.boxes)) target.own.boxes = [];
      let addedHere = 0;
      for (const nb of normBoxes) {
        const exists = target.own.boxes.some(eb =>
          Math.abs(eb.x - nb.x) < 0.008 && Math.abs(eb.y - nb.y) < 0.008 &&
          Math.abs(eb.w - nb.w) < 0.008 && Math.abs(eb.h - nb.h) < 0.008
        );
        if (!exists) {
          target.own.boxes.push({ x: nb.x, y: nb.y, w: nb.w, h: nb.h, cloned: true });
          addedHere++;
          totalBoxesAdded++;
        }
      }
      if (addedHere > 0) updatedImages++;
    }

    return { ok: true, sourceBoxes: normBoxes.length, updatedImages, totalBoxesAdded };
  }

  // ---------- 6. PDF "Verify 0 Text Remaining" Proof Check ----------
  async function verifyZeroTextPdf(pdfFileOrBlob) {
    if (!pdfFileOrBlob) throw new Error('No PDF file provided.');
    await ensurePdfLibs();
    if (!window.pdfjsLib || typeof window.pdfjsLib.getDocument !== 'function') {
      throw new Error('PDF verification engine is still loading.');
    }
    const buf = await pdfFileOrBlob.arrayBuffer();
    const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(buf), useSystemFonts: true }).promise;
    let totalChars = 0;
    const pageCount = doc.numPages || 0;
    for (let p = 1; p <= pageCount; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      for (const item of (tc && tc.items) || []) {
        const cleaned = String(item.str || '').replace(/\s+/g, '');
        totalChars += cleaned.length;
      }
    }
    try { await doc.destroy(); } catch {}
    return {
      ok: totalChars === 0,
      totalChars,
      pageCount,
      filename: pdfFileOrBlob.name || 'document.pdf',
      checkedAt: new Date().toISOString()
    };
  }

  // ---------- 7. Clinic Preset Export / Import (.jrn-preset.json) ----------
  function exportClinicPreset() {
    const proCfg = window.JRNPro && window.JRNPro.getConfig ? window.JRNPro.getConfig() : {};
    const payload = {
      schema: 'jrn-clinic-preset-v1',
      app: 'JustRemoveNames',
      exportedAt: new Date().toISOString(),
      proConfig: proCfg,
      powerConfig: getConfig()
    };
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const filename = 'justremovenames-clinic.jrn-preset.json';
    return { blob, json, filename, payload };
  }

  function importClinicPreset(jsonText) {
    let parsed;
    try {
      parsed = JSON.parse(String(jsonText || ''));
    } catch {
      return { ok: false, error: 'Invalid JSON file.' };
    }
    if (!parsed || typeof parsed !== 'object' || parsed.schema !== 'jrn-clinic-preset-v1') {
      return { ok: false, error: 'Not a valid JustRemoveNames clinic preset file.' };
    }
    // Strip prototype-pollution keys defensively
    const cleanObj = (obj) => {
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
      const res = {};
      for (const k of Object.keys(obj)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        res[k] = obj[k];
      }
      return res;
    };
    if (parsed.proConfig && window.JRNPro && typeof window.JRNPro.setConfig === 'function') {
      window.JRNPro.setConfig(cleanObj(parsed.proConfig));
    }
    if (parsed.powerConfig) {
      setConfig(cleanObj(parsed.powerConfig));
    }
    if (typeof syncPowerUI === 'function') syncPowerUI();
    return { ok: true, proConfig: window.JRNPro ? window.JRNPro.getConfig() : null, powerConfig: getConfig() };
  }

  // ---------- Mount Power Suite Card inside Settings (<aside id="asideScroll">) ----------
  let syncPowerUI = null;

  function injectPowerStyles() {
    if (document.getElementById('jrn-power-css')) return;
    const st = document.createElement('style');
    st.id = 'jrn-power-css';
    st.textContent = `
      .jrn-pwr-card{margin-top:14px;padding:14px 14px 12px;border-radius:14px;background:#FAF5EA;border:1px solid #E3DDD0;color:#0A0A0A;}
      .jrn-pwr-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;}
      .jrn-pwr-h{margin:0;font-size:12px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#0A0A0A;}
      .jrn-pwr-free{display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;background:#DFF0DF;color:#0A0A0A;font-size:11px;font-weight:800;}
      .jrn-pwr-grid{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 10px;}
      .jrn-pwr-pill{display:inline-flex;align-items:center;gap:5px;padding:5px 10px;border-radius:999px;border:1px solid #D9D3C7;background:#FFFFFF;color:#0A0A0A;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;transition:background .15s,border-color .15s;}
      .jrn-pwr-pill[aria-pressed="true"]{background:#0A0A0A;color:#FAF5EA;border-color:#0A0A0A;}
      .jrn-pwr-row{display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap;}
      .jrn-pwr-row label{font-size:12px;font-weight:700;color:#0A0A0A;}
      .jrn-pwr-inp,.jrn-pwr-sel{padding:7px 9px;border-radius:9px;border:1px solid #D9D3C7;background:#FFFFFF;color:#0A0A0A;font-size:12.5px;font-family:inherit;}
      .jrn-pwr-btn{padding:7px 11px;border-radius:9px;border:1px solid #D9D3C7;background:#FFFFFF;color:#0A0A0A;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;}
      .jrn-pwr-btn:hover{border-color:#0A0A0A;background:#F3EFE6;}
      .jrn-pwr-btn.dark{background:#0A0A0A;color:#FAF5EA;border-color:#0A0A0A;}
      .jrn-pwr-msg{font-size:11.5px;color:#65635F;margin-top:6px;min-height:16px;}
      .jrn-pro-act.verified{background:#DFF0DF!important;border-color:#01D388!important;color:#0A0A0A!important;}
    `;
    document.head.appendChild(st);
  }

  function mountPowerUI() {
    hookProFunctions();
    const aside = document.getElementById('asideScroll');
    if (!aside || document.getElementById('jrnPowerSuiteCard')) return;
    injectPowerStyles();

    const card = document.createElement('section');
    card.id = 'jrnPowerSuiteCard';
    card.className = 'jrn-pwr-card';
    card.setAttribute('aria-label', 'Power Suite Tools');

    const presetBtns = Object.values(REGEX_PRESETS).map(p =>
      '<button type="button" class="jrn-pwr-pill" data-regex-preset="' + escHtml(p.id) + '" aria-pressed="false" title="Example: ' + escHtml(p.example) + '">' + escHtml(p.label) + '</button>'
    ).join('');

    const exOpts = EXEMPTION_LABELS.map(x =>
      '<option value="' + escHtml(x.id) + '">' + escHtml(x.label) + '</option>'
    ).join('');

    card.innerHTML =
      '<div class="jrn-pwr-head">' +
        '<h3 class="jrn-pwr-h">Power Suite</h3>' +
        '<span class="jrn-pwr-free">100% Free</span>' +
      '</div>' +
      '<div style="font-size:12px;color:#65635F;margin-bottom:4px;">Smart Regex PII Presets (scans &amp; PDFs):</div>' +
      '<div class="jrn-pwr-grid" id="jrnRegexPresetGrid">' + presetBtns + '</div>' +

      '<div class="jrn-pwr-row">' +
        '<label for="jrnExemptionSel">Redaction Label</label>' +
        '<select id="jrnExemptionSel" class="jrn-pwr-sel" style="flex:1;min-width:130px;">' + exOpts + '</select>' +
      '</div>' +

      '<div class="jrn-pwr-row" style="margin-top:10px;">' +
        '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">' +
          '<input type="checkbox" id="jrnBatesChk"> Bates Numbering (PDFs)' +
        '</label>' +
      '</div>' +
      '<div class="jrn-pwr-row" id="jrnBatesFields">' +
        '<input type="text" id="jrnBatesPrefix" class="jrn-pwr-inp" style="width:96px;" placeholder="CASE-" aria-label="Bates prefix">' +
        '<input type="number" id="jrnBatesStart" class="jrn-pwr-inp" style="width:74px;" min="1" max="999999" aria-label="Bates start number">' +
        '<span id="jrnBatesPreview" style="font-size:11.5px;font-weight:700;color:#65635F;">CASE-0001</span>' +
      '</div>' +

      '<div class="jrn-pwr-row" style="margin-top:12px;padding-top:10px;border-top:1px solid #E3DDD0;">' +
        '<button type="button" class="jrn-pwr-btn" id="jrnExportPresetBtn">Export Clinic Preset</button>' +
        '<button type="button" class="jrn-pwr-btn" id="jrnImportPresetBtn">Import Preset</button>' +
        '<input type="file" id="jrnImportPresetFile" accept=".json,application/json" hidden>' +
      '</div>' +
      '<div class="jrn-pwr-msg" id="jrnPowerMsg" aria-live="polite"></div>';

    aside.appendChild(card);

    const grid = card.querySelector('#jrnRegexPresetGrid');
    const exSel = card.querySelector('#jrnExemptionSel');
    const batesChk = card.querySelector('#jrnBatesChk');
    const batesPre = card.querySelector('#jrnBatesPrefix');
    const batesStart = card.querySelector('#jrnBatesStart');
    const batesPrev = card.querySelector('#jrnBatesPreview');
    const msgEl = card.querySelector('#jrnPowerMsg');
    const expBtn = card.querySelector('#jrnExportPresetBtn');
    const impBtn = card.querySelector('#jrnImportPresetBtn');
    const impFile = card.querySelector('#jrnImportPresetFile');

    syncPowerUI = function () {
      const c = getConfig();
      const active = new Set(c.activeRegexPresets);
      grid.querySelectorAll('[data-regex-preset]').forEach(btn => {
        btn.setAttribute('aria-pressed', active.has(btn.dataset.regexPreset) ? 'true' : 'false');
      });
      exSel.value = c.exemptionLabel;
      batesChk.checked = c.batesEnabled;
      batesPre.value = c.batesPrefix;
      batesStart.value = String(c.batesStart);
      batesPrev.textContent = formatBatesLabel(0);
    };
    syncPowerUI();

    grid.addEventListener('click', e => {
      const btn = e.target.closest('[data-regex-preset]');
      if (!btn) return;
      toggleRegexPreset(btn.dataset.regexPreset);
      syncPowerUI();
      msgEl.textContent = 'Preset updated (' + cfg.activeRegexPresets.length + ' active).';
    });

    exSel.addEventListener('change', () => {
      setConfig({ exemptionLabel: exSel.value });
      msgEl.textContent = cfg.exemptionLabel ? 'Label "' + cfg.exemptionLabel + '" will be stamped on boxes.' : 'Clean solid redaction boxes enabled.';
    });

    const onBatesChange = () => {
      setConfig({
        batesEnabled: batesChk.checked,
        batesPrefix: batesPre.value || 'CASE-',
        batesStart: parseInt(batesStart.value, 10) || 1
      });
      batesPrev.textContent = formatBatesLabel(0);
    };
    batesChk.addEventListener('change', onBatesChange);
    batesPre.addEventListener('input', onBatesChange);
    batesStart.addEventListener('input', onBatesChange);

    expBtn.addEventListener('click', () => {
      const out = exportClinicPreset();
      if (window.JRNPro && window.JRNPro.triggerDownload) {
        window.JRNPro.triggerDownload(out.blob, out.filename);
      }
      msgEl.textContent = 'Exported ' + out.filename;
    });

    impBtn.addEventListener('click', () => impFile.click());
    impFile.addEventListener('change', async () => {
      const f = impFile.files && impFile.files[0];
      impFile.value = '';
      if (!f) return;
      try {
        const text = await f.text();
        const r = importClinicPreset(text);
        msgEl.textContent = r.ok ? 'Clinic preset imported & applied.' : (r.error || 'Import failed.');
      } catch {
        msgEl.textContent = 'Could not read preset file.';
      }
    });
  }

  hookProFunctions();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountPowerUI);
  } else {
    mountPowerUI();
  }

  window.JRNPower = {
    version: '2.1.0',
    REGEX_PRESETS,
    EXEMPTION_LABELS,
    getConfig,
    setConfig,
    onChange,
    toggleRegexPreset,
    matchRegexPresets,
    drawExemptionLabel,
    formatBatesLabel,
    stampBatesOnCanvas,
    ensurePdfLibs,
    mergeCleanPdfs,
    cloneMaskToBatch,
    verifyZeroTextPdf,
    exportClinicPreset,
    importClinicPreset,
    mountPowerUI
  };
})();
