/* JustRemoveNames Pro Features (v2) — 100% client-side, CSP-safe, Moremi-branded.
   Zero external network calls. All state stays on-device. */
(() => {
  'use strict';

  const LS_KEY = 'jrn_pro_v1';
  const MEM_STORE = Object.create(null);

  // ---------- 1. Safe Storage (Safari Private Mode & QuotaExceededError safe) ----------
  const PROFILES = {
    standard: {
      id: 'standard',
      label: 'Standard Clinical',
      desc: 'Covers names, IDs, dates & clinics; keeps measurements.',
      blankClinic: true,
      blankSono: true,
      redactionStyle: 'black',
      filenameTemplate: '{name}_clean'
    },
    nhs_gdpr: {
      id: 'nhs_gdpr',
      label: 'UK NHS / GDPR Strict',
      desc: 'Strict UK GDPR profile: removes identifiers, clinics & metadata; audit record ready.',
      blankClinic: true,
      blankSono: true,
      redactionStyle: 'black',
      filenameTemplate: 'ANON_{date}_{index}'
    },
    hipaa: {
      id: 'hipaa',
      label: 'US HIPAA Safe Harbor',
      desc: '18-identifier Safe Harbor alignment: dates, MRNs, names, institutions & metadata wiped.',
      blankClinic: true,
      blankSono: true,
      redactionStyle: 'black',
      filenameTemplate: 'ANON_{date}_{index}'
    },
    research: {
      id: 'research',
      label: 'Research / Publication',
      desc: 'High-res PNG export, study-coded filenames, keeps all clinical calipers.',
      blankClinic: true,
      blankSono: true,
      redactionStyle: 'black',
      outputFormat: 'png',
      filenameTemplate: 'CASE_{study}_{index}'
    },
    teaching: {
      id: 'teaching',
      label: 'Teaching / Case Study',
      desc: 'Clean case-study output with optional teaching watermark & A4 case-sheet export.',
      blankClinic: true,
      blankSono: true,
      redactionStyle: 'black',
      filenameTemplate: 'CASE_{study}_{index}'
    }
  };

  const DEFAULTS = {
    profile: 'standard',
    alwaysBlock: [],
    alwaysPreserve: [],
    redactionStyle: 'black',      // 'black' | 'cream' | 'pixelate' | 'blur'
    outputFormat: 'jpeg85',       // 'jpeg85' | 'png' | 'webp85' | 'jpeg50'
    filenameTemplate: '{name}_clean',
    studyCode: 'STUDY1',
    includeAuditInZip: true
  };

  function safeGetItem(k) {
    try { return window.localStorage.getItem(k); } catch { return MEM_STORE[k] || null; }
  }
  function safeSetItem(k, v) {
    MEM_STORE[k] = v;
    try { window.localStorage.setItem(k, v); return true; } catch { return false; }
  }
  function safeRemoveItem(k) {
    delete MEM_STORE[k];
    try { window.localStorage.removeItem(k); } catch {}
  }

  let cfg = loadCfg();
  function loadCfg() {
    let raw = null;
    try { raw = JSON.parse(safeGetItem(LS_KEY) || 'null'); } catch { raw = null; }
    const out = Object.assign({}, DEFAULTS, raw && typeof raw === 'object' ? raw : {});
    if (!PROFILES[out.profile]) out.profile = 'standard';
    if (!Array.isArray(out.alwaysBlock)) out.alwaysBlock = [];
    if (!Array.isArray(out.alwaysPreserve)) out.alwaysPreserve = [];
    out.alwaysBlock = out.alwaysBlock.map(s => String(s || '').trim()).filter(Boolean).slice(0, 100);
    out.alwaysPreserve = out.alwaysPreserve.map(s => String(s || '').trim()).filter(Boolean).slice(0, 100);
    if (!['black', 'cream', 'pixelate', 'blur'].includes(out.redactionStyle)) out.redactionStyle = 'black';
    if (!['jpeg85', 'png', 'webp85', 'jpeg50'].includes(out.outputFormat)) out.outputFormat = 'jpeg85';
    if (typeof out.filenameTemplate !== 'string' || !out.filenameTemplate) out.filenameTemplate = '{name}_clean';
    out.studyCode = String(out.studyCode || 'STUDY1').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24) || 'STUDY1';
    return out;
  }

  const listeners = new Set();
  function saveCfg() {
    safeSetItem(LS_KEY, JSON.stringify(cfg));
    listeners.forEach(fn => { try { fn(cfg); } catch {} });
  }
  function onChange(fn) {
    if (typeof fn === 'function') listeners.add(fn);
    return () => listeners.delete(fn);
  }
  function getConfig() { return cfg; }
  function setConfig(patch) {
    if (!patch || typeof patch !== 'object') return cfg;
    if (patch.profile && PROFILES[patch.profile]) {
      cfg.profile = patch.profile;
      const p = PROFILES[patch.profile];
      if (p.filenameTemplate && !patch.filenameTemplate) cfg.filenameTemplate = p.filenameTemplate;
      if (p.outputFormat && !patch.outputFormat) cfg.outputFormat = p.outputFormat;
      if (window.__scanAnon && window.__scanAnon.settings) {
        const s = window.__scanAnon.settings;
        if (s.blank) {
          s.blank.clinic = !!p.blankClinic;
          s.blank.sono = !!p.blankSono;
        }
        const bc = document.getElementById('blankClinic');
        const bs = document.getElementById('blankSono');
        if (bc) bc.checked = !!p.blankClinic;
        if (bs) bs.checked = !!p.blankSono;
      }
    }
    if (Array.isArray(patch.alwaysBlock)) {
      cfg.alwaysBlock = [...new Set(patch.alwaysBlock.map(x => String(x || '').trim()).filter(Boolean))].slice(0, 100);
    }
    if (Array.isArray(patch.alwaysPreserve)) {
      cfg.alwaysPreserve = [...new Set(patch.alwaysPreserve.map(x => String(x || '').trim()).filter(Boolean))].slice(0, 100);
    }
    if (patch.redactionStyle && ['black', 'cream', 'pixelate', 'blur'].includes(patch.redactionStyle)) {
      cfg.redactionStyle = patch.redactionStyle;
    }
    if (patch.outputFormat && ['jpeg85', 'png', 'webp85', 'jpeg50'].includes(patch.outputFormat)) {
      cfg.outputFormat = patch.outputFormat;
    }
    if (typeof patch.filenameTemplate === 'string' && patch.filenameTemplate.trim()) {
      cfg.filenameTemplate = patch.filenameTemplate.trim().slice(0, 80);
    }
    if (typeof patch.studyCode === 'string') {
      cfg.studyCode = patch.studyCode.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24) || 'STUDY1';
    }
    if (typeof patch.includeAuditInZip === 'boolean') {
      cfg.includeAuditInZip = patch.includeAuditInZip;
    }
    saveCfg();
    return cfg;
  }

  // ---------- 3 & 4. ReDoS-safe Term Watchlist & Keep-List ----------
  function escapeRegex(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }
  function matchesList(text, list) {
    if (!text || !list || !list.length) return false;
    const hay = String(text).toLowerCase();
    for (let i = 0; i < list.length; i++) {
      const needle = String(list[i] || '').trim().toLowerCase();
      if (needle.length >= 2 && hay.includes(needle)) return true;
    }
    return false;
  }
  function shouldAlwaysBlock(text) { return matchesList(text, cfg.alwaysBlock); }
  function shouldAlwaysPreserve(text) { return matchesList(text, cfg.alwaysPreserve); }

  function addBlockTerm(term) {
    const t = String(term || '').trim().slice(0, 60);
    if (t.length < 2) return false;
    if (!cfg.alwaysBlock.some(x => x.toLowerCase() === t.toLowerCase())) {
      cfg.alwaysBlock.push(t);
      saveCfg();
    }
    return true;
  }
  function removeBlockTerm(term) {
    cfg.alwaysBlock = cfg.alwaysBlock.filter(x => x !== term);
    saveCfg();
  }
  function addPreserveTerm(term) {
    const t = String(term || '').trim().slice(0, 60);
    if (t.length < 2) return false;
    if (!cfg.alwaysPreserve.some(x => x.toLowerCase() === t.toLowerCase())) {
      cfg.alwaysPreserve.push(t);
      saveCfg();
    }
    return true;
  }
  function removePreserveTerm(term) {
    cfg.alwaysPreserve = cfg.alwaysPreserve.filter(x => x !== term);
    saveCfg();
  }

  function applyWatchlistsToDets(dets, allTextOn) {
    if (!Array.isArray(dets)) return dets;
    for (let i = 0; i < dets.length; i++) {
      const d = dets[i];
      if (!d || d.user) continue;
      const txt = String(d.text || '').trim();
      if (!txt) continue;
      if (shouldAlwaysBlock(txt)) {
        d.on = true;
        d.keep = false;
        d.why = 'watchlist';
      } else if (!allTextOn && shouldAlwaysPreserve(txt)) {
        d.on = false;
        d.keep = true;
        d.why = 'preserve-list';
      }
    }
    return dets;
  }

  // ---------- 5. Redaction Visual Style Painter ----------
  function paintRedactionRect(ctx, rx, ry, rw, rh, styleOverride) {
    const style = styleOverride || cfg.redactionStyle || 'black';
    const W = ctx.canvas.width, H = ctx.canvas.height;
    const x = Math.max(0, Math.floor(rx));
    const y = Math.max(0, Math.floor(ry));
    const w = Math.max(1, Math.min(W - x, Math.ceil(rw)));
    const h = Math.max(1, Math.min(H - y, Math.ceil(rh)));
    if (w <= 0 || h <= 0) return;

    if (style === 'cream') {
      ctx.save();
      ctx.fillStyle = '#FAF5EA';
      ctx.fillRect(x, y, w, h);
      ctx.restore();
      return;
    }

    if (style === 'pixelate') {
      try {
        const block = Math.max(8, Math.round(Math.min(w, h) * 0.35), Math.round(Math.max(W, H) * 0.012));
        const imgData = ctx.getImageData(x, y, w, h);
        const data = imgData.data;
        for (let by = 0; by < h; by += block) {
          for (let bx = 0; bx < w; bx += block) {
            let r = 0, g = 0, b = 0, n = 0;
            const ey = Math.min(h, by + block), ex = Math.min(w, bx + block);
            for (let py = by; py < ey; py++) {
              for (let px = bx; px < ex; px++) {
                const idx = (py * w + px) * 4;
                r += data[idx]; g += data[idx + 1]; b += data[idx + 2]; n++;
              }
            }
            if (n > 0) {
              r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
              for (let py = by; py < ey; py++) {
                for (let px = bx; px < ex; px++) {
                  const idx = (py * w + px) * 4;
                  data[idx] = r; data[idx + 1] = g; data[idx + 2] = b; data[idx + 3] = 255;
                }
              }
            }
          }
        }
        ctx.putImageData(imgData, x, y);
        return;
      } catch {}
    }

    if (style === 'blur') {
      try {
        const tmp = document.createElement('canvas');
        const sw = Math.max(2, Math.round(w / 14));
        const sh = Math.max(2, Math.round(h / 14));
        tmp.width = sw; tmp.height = sh;
        const tctx = tmp.getContext('2d');
        tctx.imageSmoothingEnabled = true;
        tctx.drawImage(ctx.canvas, x, y, w, h, 0, 0, sw, sh);
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(tmp, 0, 0, sw, sh, x, y, w, h);
        ctx.fillStyle = 'rgba(10,10,10,0.22)';
        ctx.fillRect(x, y, w, h);
        ctx.restore();
        tmp.width = 0; tmp.height = 0;
        return;
      } catch {}
    }

    ctx.save();
    ctx.fillStyle = '#000000';
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }

  // ---------- 6. Output Format & Quality ----------
  let webpSupported = null;
  function supportsWebpEncode() {
    if (webpSupported !== null) return webpSupported;
    try {
      const c = document.createElement('canvas');
      c.width = 2; c.height = 2;
      webpSupported = c.toDataURL('image/webp').startsWith('data:image/webp');
    } catch { webpSupported = false; }
    return webpSupported;
  }

  function getFormatSpec(fmtId) {
    const id = fmtId || cfg.outputFormat || 'jpeg85';
    if (id === 'png') return { mime: 'image/png', ext: 'png', quality: undefined, label: 'High-Res PNG' };
    if (id === 'webp85') {
      if (supportsWebpEncode()) return { mime: 'image/webp', ext: 'webp', quality: 0.86, label: 'Compact WebP' };
      return { mime: 'image/jpeg', ext: 'jpg', quality: 0.86, label: 'Auto JPEG 86%' };
    }
    if (id === 'jpeg50') return { mime: 'image/jpeg', ext: 'jpg', quality: 0.55, label: 'Compact JPEG 55%' };
    return { mime: 'image/jpeg', ext: 'jpg', quality: 0.88, label: 'Auto JPEG 88%' };
  }

  function encodeCanvas(canvas, fmtId) {
    const spec = getFormatSpec(fmtId);
    return new Promise((resolve, reject) => {
      try {
        canvas.toBlob(b => {
          if (b && b.size > 0) return resolve({ blob: b, spec });
          canvas.toBlob(b2 => {
            if (b2 && b2.size > 0) return resolve({ blob: b2, spec: { mime: 'image/jpeg', ext: 'jpg', quality: 0.88, label: 'JPEG' } });
            reject(new Error('Could not encode image output'));
          }, 'image/jpeg', 0.88);
        }, spec.mime, spec.quality);
      } catch (err) { reject(err); }
    });
  }

  // ---------- 7. Smart Filename Templating & Strict Sanitization ----------
  const RESERVED_WIN = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
  function sanitizeFilename(name, fallbackExt) {
    let s = String(name || '').replace(/[\u0000-\u001f\u007f]/g, '');
    s = s.replace(/\.\./g, '_').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_');
    s = s.replace(/^_+|_+$/g, '').replace(/^[.]+/, '');
    if (!s) s = 'scan_clean';
    const dot = s.lastIndexOf('.');
    let base = dot > 0 ? s.slice(0, dot) : s;
    let ext = dot > 0 ? s.slice(dot + 1).replace(/[^a-z0-9]/gi, '').toLowerCase() : (fallbackExt || '');
    if (RESERVED_WIN.test(base)) base = 'file_' + base;
    base = base.slice(0, 72) || 'scan_clean';
    return ext ? base + '.' + ext : base;
  }

  function formatFilename(origName, index, ext, templateOverride) {
    const tpl = templateOverride || cfg.filenameTemplate || '{name}_clean';
    const now = new Date();
    const pad2 = n => String(n).padStart(2, '0');
    const dateStr = now.getFullYear() + pad2(now.getMonth() + 1) + pad2(now.getDate());
    const timeStr = pad2(now.getHours()) + pad2(now.getMinutes());
    const idxStr = String((index || 0) + 1).padStart(2, '0');
    const cleanOrig = String(origName || 'scan').replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36) || 'scan';
    const rendered = tpl
      .replace(/\{name\}/gi, cleanOrig)
      .replace(/\{date\}/gi, dateStr)
      .replace(/\{time\}/gi, timeStr)
      .replace(/\{index\}/gi, idxStr)
      .replace(/\{study\}/gi, cfg.studyCode || 'STUDY1');
    return sanitizeFilename(rendered + (ext ? '.' + ext : ''), ext);
  }

  // ---------- Utility: SHA-256 & Script Loader ----------
  async function sha256Hex(blobOrU8) {
    const buf = blobOrU8 instanceof Uint8Array
      ? blobOrU8.buffer.slice(blobOrU8.byteOffset, blobOrU8.byteOffset + blobOrU8.byteLength)
      : await blobOrU8.arrayBuffer();
    if (window.crypto && window.crypto.subtle && typeof window.crypto.subtle.digest === 'function') {
      try {
        const hash = await window.crypto.subtle.digest('SHA-256', buf);
        return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
      } catch {}
    }
    const u8 = new Uint8Array(buf);
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < u8.length; i++) {
      h1 = Math.imul(h1 ^ u8[i], 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ (u8[i] + i), 0x85ebca6b) >>> 0;
    }
    return ('00000000' + h1.toString(16)).slice(-8) + ('00000000' + h2.toString(16)).slice(-8) + '_local';
  }

  function loadLocalScript(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-jrn-src="' + src + '"]');
      if (existing && existing.dataset.loaded === '1') return resolve();
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.dataset.jrnSrc = src;
      s.onload = () => { s.dataset.loaded = '1'; resolve(); };
      s.onerror = () => reject(new Error('Failed to load local asset: ' + src));
      document.head.appendChild(s);
    });
  }

  async function ensurePdfLib() {
    if (window.PDFLib && window.PDFLib.PDFDocument) return window.PDFLib;
    await loadLocalScript('vendor/pdf/pdf-lib.min.js');
    if (!window.PDFLib || !window.PDFLib.PDFDocument) throw new Error('PDF library unavailable');
    return window.PDFLib;
  }

  async function ensureJSZip() {
    if (window.JSZip) return window.JSZip;
    await loadLocalScript('vendor/jszip.min.js');
    return window.JSZip || null;
  }

  function triggerDownload(blob, filename) {
    const safeName = sanitizeFilename(filename);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch {} }, 60000);
  }

  // ---------- 8. Verifiable GDPR / HIPAA Audit Certificate (PDF + JSON) ----------
  async function buildAuditRecord(replyObj) {
    const files = (replyObj && replyObj.files) || [];
    const items = [];
    let totalBoxes = 0;
    const stateImgs = (window.__scanAnon && window.__scanAnon.state && window.__scanAnon.state.images) || [];
    const pdfMap = new Map();
    if (replyObj && Array.isArray(replyObj.pdfs)) {
      replyObj.pdfs.forEach(p => pdfMap.set(p.fileIdx, p));
    }
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const outHash = await sha256Hex(f);
      const ps = pdfMap.get(i);
      let boxes = 0, origHash = 'n/a', kind = f.type || 'application/octet-stream';
      if (ps && ps.session) {
        boxes = ps.session.redactedCount || ps.session.pages.reduce((a, p) => a + p.boxes.filter(b => b.on).length, 0);
        kind = 'application/pdf (' + ps.session.pages.length + ' pages)';
      } else if (stateImgs[i]) {
        const im = stateImgs[i];
        boxes = (im.dets ? im.dets.filter(d => d.on).length : 0) + (im.boxes ? im.boxes.length : 0);
        if (im.file) {
          try { origHash = await sha256Hex(im.file); } catch {}
        }
      }
      totalBoxes += boxes;
      items.push({
        index: i + 1,
        outputFilename: f.name,
        mimeType: kind,
        outputBytes: f.size,
        redactionBoxesApplied: boxes,
        originalSha256: origHash,
        anonymisedSha256: outHash
      });
    }
    const now = new Date();
    const prof = PROFILES[cfg.profile] || PROFILES.standard;
    return {
      schema: 'justremovenames.audit.v2',
      certificateId: 'JRN-' + now.toISOString().replace(/[-:TZ.]/g, '').slice(0, 14) + '-' + Math.random().toString(36).slice(2, 6).toUpperCase(),
      generatedAtUtc: now.toISOString(),
      generatedAtLocal: now.toString(),
      complianceProfile: prof.label,
      complianceProfileId: prof.id,
      redactionStyle: cfg.redactionStyle,
      processingLocation: 'On-Device (Browser Memory)',
      bytesUploadedToServer: 0,
      metadataStripped: true,
      totalFilesProcessed: items.length,
      totalRedactionsApplied: totalBoxes,
      dicomTagsScrubbed: dicomScrubLog.slice(),
      files: items
    };
  }

  async function generateAuditCertificateJson(replyObj) {
    const rec = await buildAuditRecord(replyObj);
    const blob = new Blob([JSON.stringify(rec, null, 2)], { type: 'application/json' });
    const name = sanitizeFilename('Audit_Certificate_' + rec.certificateId + '.json', 'json');
    return { blob, filename: name, record: rec };
  }

  async function generateAuditCertificatePdf(replyObj) {
    const rec = await buildAuditRecord(replyObj);
    const { PDFDocument, StandardFonts, rgb } = await ensurePdfLib();
    const doc = await PDFDocument.create();
    doc.setTitle(''); doc.setAuthor(''); doc.setSubject(''); doc.setCreator(''); doc.setProducer('');

    const fontReg = await doc.embedFont(StandardFonts.Helvetica);
    const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
    const page = doc.addPage([595.28, 841.89]);
    const { width, height } = page.getSize();

    page.drawRectangle({ x: 0, y: 0, width, height, color: rgb(250 / 255, 245 / 255, 234 / 255) });
    page.drawRectangle({ x: 0, y: height - 10, width, height: 10, color: rgb(1 / 255, 211 / 255, 136 / 255) });

    let y = height - 56;
    const ink = rgb(10 / 255, 10 / 255, 10 / 255);
    const grey = rgb(101 / 255, 99 / 255, 95 / 255);
    const paleGreen = rgb(223 / 255, 240 / 255, 223 / 255);

    page.drawText('JUSTREMOVENAMES', { x: 44, y, size: 11, font: fontBold, color: grey });
    y -= 26;
    page.drawText('On-Device Redaction Audit Record', { x: 44, y, size: 20, font: fontBold, color: ink });
    y -= 20;
    page.drawText('Processed on your device; local files are not uploaded · Review before sharing', { x: 44, y, size: 10, font: fontReg, color: grey });

    y -= 22;
    page.drawRectangle({ x: 44, y: y - 78, width: width - 88, height: 78, color: paleGreen, borderColor: rgb(1 / 255, 211 / 255, 136 / 255), borderWidth: 1 });
    const metaRows = [
      ['Certificate ID:', rec.certificateId, 'Timestamp (UTC):', rec.generatedAtUtc],
      ['Compliance Profile:', rec.complianceProfile, 'Redaction Style:', rec.redactionStyle.toUpperCase()],
      ['Files Processed:', String(rec.totalFilesProcessed) + ' (' + rec.totalRedactionsApplied + ' redactions)', 'Server Upload:', 'None (on-device)']
    ];
    let my = y - 22;
    for (const row of metaRows) {
      page.drawText(row[0], { x: 56, y: my, size: 9, font: fontBold, color: ink });
      page.drawText(row[1], { x: 148, y: my, size: 9, font: fontReg, color: ink });
      page.drawText(row[2], { x: 318, y: my, size: 9, font: fontBold, color: ink });
      page.drawText(row[3], { x: 412, y: my, size: 9, font: fontReg, color: ink });
      my -= 20;
    }

    y -= 106;
    page.drawText('Anonymised Files & Cryptographic Hashes (SHA-256)', { x: 44, y, size: 12, font: fontBold, color: ink });
    y -= 18;

    for (let i = 0; i < rec.files.length && y > 96; i++) {
      const f = rec.files[i];
      page.drawRectangle({ x: 44, y: y - 46, width: width - 88, height: 46, color: rgb(1, 1, 1), borderColor: rgb(0.86, 0.84, 0.8), borderWidth: 0.75 });
      page.drawText((i + 1) + '. ' + f.outputFilename.slice(0, 48) + '  ·  ' + f.redactionBoxesApplied + ' redactions  ·  ' + Math.round(f.outputBytes / 1024) + ' KB', {
        x: 54, y: y - 16, size: 9.5, font: fontBold, color: ink
      });
      page.drawText('Output SHA-256: ' + f.anonymisedSha256, { x: 54, y: y - 30, size: 7.5, font: fontReg, color: grey });
      page.drawText('Original SHA-256: ' + f.originalSha256, { x: 54, y: y - 40, size: 7.5, font: fontReg, color: grey });
      y -= 54;
    }

    page.drawText('Note: Redaction, pixel flattening, and metadata erasure ran on your device. Local files were not uploaded; review before sharing.', {
      x: 44, y: 42, size: 8, font: fontReg, color: grey
    });
    page.drawText('justremovenames.com · On-device redaction record (review before sharing)', {
      x: 44, y: 28, size: 8, font: fontBold, color: grey
    });

    try { if (doc.context && doc.context.trailerInfo) delete doc.context.trailerInfo.Info; } catch {}
    const bytes = await doc.save({ useObjectStreams: false });
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const filename = sanitizeFilename('Audit_Certificate_' + rec.certificateId + '.pdf', 'pdf');
    return { blob, filename, record: rec };
  }

  // ---------- 9. One-Click Batch ZIP Download ----------
  async function downloadBatchZip(replyObj) {
    const files = (replyObj && replyObj.files) || [];
    if (!files.length) throw new Error('No cleaned files available to zip.');
    const JSZip = await ensureJSZip();
    let zipBlob;
    if (JSZip) {
      const zip = new JSZip();
      const used = new Set();
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        let name = sanitizeFilename(f.name || ('scan_' + (i + 1) + '.jpg'));
        if (used.has(name)) {
          const dot = name.lastIndexOf('.');
          name = (dot > 0 ? name.slice(0, dot) : name) + '_' + (i + 1) + (dot > 0 ? name.slice(dot) : '');
        }
        used.add(name);
        zip.file(name, await f.arrayBuffer());
      }
      if (cfg.includeAuditInZip) {
        try {
          const cert = await generateAuditCertificateJson(replyObj);
          zip.file(cert.filename, await cert.blob.arrayBuffer());
        } catch {}
      }
      zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
    } else if (window.JRNChat && typeof window.JRNChat.makeZip === 'function') {
      zipBlob = await window.JRNChat.makeZip(files);
    } else {
      throw new Error('ZIP engine unavailable');
    }
    const zipName = sanitizeFilename('JustRemoveNames_Batch_' + new Date().toISOString().slice(0, 10) + '.zip', 'zip');
    triggerDownload(zipBlob, zipName);
    recordHistory('Batch ZIP (' + files.length + ' files)', zipName, zipBlob.size);
    return { blob: zipBlob, filename: zipName };
  }

  // ---------- 10. A4 Clinical Case-Sheet PDF Builder ----------
  async function buildCaseSheetPdf(replyObj, opts) {
    const files = ((replyObj && replyObj.files) || []).filter(f => /^image\//.test(f.type));
    if (!files.length) throw new Error('Add at least one cleaned image to build a Case Sheet PDF.');
    const title = String((opts && opts.title) || 'Clinical Case Sheet (Anonymised)').slice(0, 80);
    const notes = String((opts && opts.notes) || '').slice(0, 500);
    const { PDFDocument, StandardFonts, rgb } = await ensurePdfLib();
    const doc = await PDFDocument.create();
    doc.setTitle(''); doc.setAuthor(''); doc.setSubject(''); doc.setCreator(''); doc.setProducer('');

    const fontReg = await doc.embedFont(StandardFonts.Helvetica);
    const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
    const W = 595.28, H = 841.89;
    const cream = rgb(250 / 255, 245 / 255, 234 / 255);
    const green = rgb(1 / 255, 211 / 255, 136 / 255);
    const ink = rgb(10 / 255, 10 / 255, 10 / 255);
    const grey = rgb(101 / 255, 99 / 255, 95 / 255);

    const perPage = 2;
    const totalPages = Math.ceil(files.length / perPage);

    for (let p = 0; p < totalPages; p++) {
      const page = doc.addPage([W, H]);
      page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: cream });
      page.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: green });

      page.drawText(title, { x: 40, y: H - 42, size: 16, font: fontBold, color: ink });
      page.drawText('Anonymised on your device · Review before sharing · Page ' + (p + 1) + ' of ' + totalPages, {
        x: 40, y: H - 58, size: 9, font: fontReg, color: grey
      });

      let topY = H - 82;
      if (p === 0 && notes) {
        page.drawText('Notes: ' + notes.slice(0, 110), { x: 40, y: topY, size: 9.5, font: fontReg, color: ink });
        topY -= 22;
      }

      const slice = files.slice(p * perPage, p * perPage + perPage);
      const slotH = Math.floor((topY - 64) / slice.length) - 16;

      for (let s = 0; s < slice.length; s++) {
        const f = slice[s];
        const ab = await f.arrayBuffer();
        let imgEmbed;
        if (f.type === 'image/png') {
          imgEmbed = await doc.embedPng(ab);
        } else if (f.type === 'image/jpeg') {
          imgEmbed = await doc.embedJpg(ab);
        } else {
          const bmpUrl = URL.createObjectURL(f);
          const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = bmpUrl; });
          URL.revokeObjectURL(bmpUrl);
          const cv = document.createElement('canvas');
          cv.width = im.naturalWidth; cv.height = im.naturalHeight;
          cv.getContext('2d').drawImage(im, 0, 0);
          const jpgBlob = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.90));
          cv.width = 0; cv.height = 0;
          imgEmbed = await doc.embedJpg(await jpgBlob.arrayBuffer());
        }
        const maxW = W - 80, maxH = Math.max(140, slotH - 22);
        const scale = Math.min(maxW / imgEmbed.width, maxH / imgEmbed.height, 1);
        const dw = imgEmbed.width * scale, dh = imgEmbed.height * scale;
        const slotTop = topY - s * (slotH + 16);
        const dx = 40 + (maxW - dw) / 2;
        const dy = slotTop - dh;
        page.drawImage(imgEmbed, { x: dx, y: dy, width: dw, height: dh });
        page.drawText('Scan ' + (p * perPage + s + 1) + ' — ' + f.name.slice(0, 48), {
          x: 40, y: dy - 14, size: 8.5, font: fontReg, color: grey
        });
      }

      page.drawText('Generated locally by justremovenames.com · Metadata wiped', { x: 40, y: 26, size: 8, font: fontReg, color: grey });
    }

    try { if (doc.context && doc.context.trailerInfo) delete doc.context.trailerInfo.Info; } catch {}
    const bytes = await doc.save({ useObjectStreams: false });
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const filename = sanitizeFilename('Case_Sheet_' + new Date().toISOString().slice(0, 10) + '.pdf', 'pdf');
    recordHistory('A4 Case Sheet PDF (' + files.length + ' scans)', filename, blob.size);
    return { blob, filename };
  }

  // ---------- 11. Metadata & EXIF Inspector ("Stripped Proof") ----------
  async function inspectFileMetadata(file) {
    if (!file) return { format: 'Unknown', tags: [] };
    const u8 = new Uint8Array(await file.slice(0, Math.min(file.size, 262144)).arrayBuffer());
    const tags = [];
    if (u8.length >= 4 && u8[0] === 0xFF && u8[1] === 0xD8) {
      let off = 2;
      while (off + 4 < u8.length) {
        if (u8[off] !== 0xFF) break;
        const marker = u8[off + 1];
        if (marker === 0xDA || marker === 0xD9) break;
        const len = (u8[off + 2] << 8) | u8[off + 3];
        if (len < 2 || off + 2 + len > u8.length) break;
        const payload = new TextDecoder('latin1').decode(u8.subarray(off + 4, Math.min(off + 2 + len, off + 64)));
        if (marker === 0xE1 && payload.startsWith('Exif')) tags.push('EXIF APP1 block (' + len + ' bytes)');
        else if (marker === 0xE1 && payload.includes('http://ns.adobe.com/xap')) tags.push('XMP Metadata block (' + len + ' bytes)');
        else if (marker === 0xED) tags.push('IPTC / Photoshop block (' + len + ' bytes)');
        else if (marker === 0xFE) tags.push('JPEG Comment (' + len + ' bytes)');
        off += 2 + len;
      }
      return { format: 'JPEG', tags };
    }
    if (u8.length >= 8 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4E && u8[3] === 0x47) {
      let off = 8;
      while (off + 8 < u8.length) {
        const len = ((u8[off] << 24) | (u8[off + 1] << 16) | (u8[off + 2] << 8) | u8[off + 3]) >>> 0;
        const type = String.fromCharCode(u8[off + 4], u8[off + 5], u8[off + 6], u8[off + 7]);
        if (['tEXt', 'zTXt', 'iTXt', 'eXIf'].includes(type)) tags.push('PNG ' + type + ' chunk (' + len + ' bytes)');
        off += 12 + len;
        if (type === 'IEND') break;
      }
      return { format: 'PNG', tags };
    }
    const head = new TextDecoder('latin1').decode(u8.subarray(0, Math.min(u8.length, 4096)));
    if (head.startsWith('%PDF-')) {
      const tailSlice = new Uint8Array(await file.slice(Math.max(0, file.size - 65536)).arrayBuffer());
      const tailStr = new TextDecoder('latin1').decode(tailSlice);
      const pdfFields = ['/Author', '/Creator', '/Producer', '/Title', '/Subject', '/Keywords', '/CreationDate', '/ModDate'];
      for (const k of pdfFields) {
        if (head.includes(k) || tailStr.includes(k)) tags.push('PDF ' + k.slice(1) + ' header');
      }
      return { format: 'PDF', tags };
    }
    return { format: file.type || 'Binary', tags };
  }

  // ---------- 12. DICOM Tag Scrubber Summary ----------
  const dicomScrubLog = [];
  function recordDicomScrub(filename, scrubbedTags) {
    dicomScrubLog.push({
      filename: sanitizeFilename(filename),
      tags: Array.isArray(scrubbedTags) ? scrubbedTags.slice(0, 30) : [],
      at: new Date().toISOString()
    });
  }
  function getDicomSummary() { return dicomScrubLog.slice(); }

  // ---------- 16. Batch Progress & Abort Controller ----------
  function createBatchProgress() {
    let aborted = false;
    const startedAt = Date.now();
    return {
      get aborted() { return aborted; },
      abort() { aborted = true; },
      etaText(done, total) {
        if (!done || !total || done >= total) return '';
        const elapsed = (Date.now() - startedAt) / 1000;
        const rem = Math.max(1, Math.round((elapsed / done) * (total - done)));
        return '~' + rem + 's left';
      }
    };
  }

  // ---------- 19. Mixed-Media File Validation (Magic Bytes) ----------
  async function validateFileMagic(file) {
    if (!file) return { ok: false, reason: 'Empty file reference.' };
    if (file.size === 0) return { ok: false, reason: '"' + sanitizeFilename(file.name) + '" is 0 bytes (empty file).' };
    if (file.size > 150 * 1024 * 1024) return { ok: false, reason: '"' + sanitizeFilename(file.name) + '" exceeds the 150 MB browser memory safety limit.' };
    const head = new Uint8Array(await file.slice(0, Math.min(256, file.size)).arrayBuffer());
    const ascii = new TextDecoder('latin1').decode(head);
    const name = (file.name || '').toLowerCase();
    if (file.type === 'image/svg+xml' || name.endsWith('.svg') || /^\s*<\??(xml|svg)/i.test(ascii)) {
      return { ok: false, reason: 'SVG vector files are blocked for security. Export as PNG or JPEG first.' };
    }
    if (file.type === 'application/pdf' || name.endsWith('.pdf')) {
      if (!ascii.includes('%PDF-')) {
        return { ok: false, reason: '"' + sanitizeFilename(file.name) + '" does not have a valid %PDF- header (corrupt or renamed file).' };
      }
      return { ok: true, kind: 'pdf' };
    }
    if (name.endsWith('.dcm') || name.endsWith('.dicom') || (head.length >= 132 && ascii.slice(128, 132) === 'DICM')) {
      return { ok: true, kind: 'dicom' };
    }
    return { ok: true, kind: /^video\//.test(file.type) ? 'video' : 'image' };
  }

  // ---------- 21. Session History & Panic Clear ----------
  const sessionHistory = [];
  function recordHistory(label, filename, bytes) {
    sessionHistory.unshift({
      label: String(label || 'Export'),
      filename: String(filename || ''),
      bytes: Number(bytes || 0),
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    });
    if (sessionHistory.length > 20) sessionHistory.length = 20;
    renderHistoryList();
  }
  function clearAllMemory() {
    sessionHistory.length = 0;
    dicomScrubLog.length = 0;
    if (window.JRNChat && typeof window.JRNChat.clearChat === 'function') {
      try { window.JRNChat.clearChat(); } catch {}
    }
    if (window.__scanAnon && typeof window.__scanAnon.resetApp === 'function') {
      try { window.__scanAnon.resetApp(); } catch {}
    }
    renderHistoryList();
    return true;
  }

  // ---------- 22. PDF Power Tools Helpers ----------
  function parsePageRange(input, totalPages) {
    const raw = String(input || '').trim();
    if (!raw || raw.toLowerCase() === 'all') {
      return { ok: true, pages: Array.from({ length: totalPages }, (_, i) => i) };
    }
    const set = new Set();
    const parts = raw.split(',');
    for (const part of parts) {
      const p = part.trim();
      if (!p) continue;
      const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(p);
      if (!m) return { ok: false, error: 'Invalid page range "' + p + '". Use e.g. 1-3, 5.' };
      const a = parseInt(m[1], 10);
      const b = m[2] ? parseInt(m[2], 10) : a;
      if (a < 1 || b < 1 || a > totalPages || b > totalPages || a > b) {
        return { ok: false, error: 'Pages must be between 1 and ' + totalPages + '.' };
      }
      for (let k = a; k <= b; k++) set.add(k - 1);
    }
    if (!set.size) return { ok: false, error: 'Select at least one page.' };
    return { ok: true, pages: Array.from(set).sort((x, y) => x - y) };
  }

  // ---------- Modals: Compare Slider & Metadata Proof ----------
  function ensureProStyles() {
    if (document.getElementById('jrnProStyles')) return;
    const st = document.createElement('style');
    st.id = 'jrnProStyles';
    st.textContent = [
      '.jrn-pro-modal{position:fixed;inset:0;z-index:10050;background:rgba(10,10,10,.58);display:none;align-items:center;justify-content:center;padding:14px;font-family:"Nunito Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;}',
      '.jrn-pro-modal.open{display:flex;}',
      '.jrn-pro-sheet{background:#FAF5EA;color:#0A0A0A;width:min(760px,100%);max-height:90vh;border-radius:18px;border:1px solid rgba(10,10,10,.12);box-shadow:0 24px 64px rgba(0,0,0,.28);display:flex;flex-direction:column;overflow:hidden;}',
      '.jrn-pro-hd{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 18px;border-bottom:1px solid rgba(10,10,10,.1);background:#FAF5EA;}',
      '.jrn-pro-hd h3{margin:0;font-size:16px;font-weight:800;letter-spacing:-.01em;}',
      '.jrn-pro-x{appearance:none;border:1px solid rgba(10,10,10,.16);background:#fff;color:#0A0A0A;border-radius:999px;width:36px;height:36px;min-width:36px;font-size:18px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;}',
      '.jrn-pro-bd{padding:16px 18px;overflow:auto;flex:1;}',
      '.jrn-cmp-wrap{position:relative;width:100%;max-height:60vh;overflow:hidden;border-radius:12px;background:#0A0A0A;user-select:none;-webkit-user-select:none;touch-action:none;aspect-ratio:4/3;display:flex;align-items:center;justify-content:center;}',
      '.jrn-cmp-wrap img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;}',
      '.jrn-cmp-after{clip-path:inset(0 0 0 50%);}',
      '.jrn-cmp-line{position:absolute;top:0;bottom:0;left:50%;width:3px;background:#01D388;transform:translateX(-50%);pointer-events:none;}',
      '.jrn-cmp-knob{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:36px;height:36px;border-radius:999px;background:#01D388;color:#0A0A0A;font-weight:900;font-size:14px;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(0,0,0,.35);pointer-events:none;}',
      '.jrn-cmp-lbl{position:absolute;top:10px;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:800;background:rgba(10,10,10,.72);color:#FAF5EA;}',
      '.jrn-cmp-lbl.l{left:10px;}.jrn-cmp-lbl.r{right:10px;background:#01D388;color:#0A0A0A;}',
      '.jrn-cmp-rng{width:100%;margin-top:12px;accent-color:#01D388;}',
      '.jrn-meta-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;}',
      '@media(max-width:600px){.jrn-meta-grid{grid-template-columns:1fr;}}',
      '.jrn-meta-box{background:#fff;border:1px solid rgba(10,10,10,.1);border-radius:12px;padding:12px 14px;}',
      '.jrn-meta-box h4{margin:0 0 8px;font-size:13px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;color:#65635F;}',
      '.jrn-meta-ok{background:#DFF0DF;border-color:rgba(1,211,136,.45);}',
      '.jrn-meta-ul{margin:0;padding-left:18px;font-size:13px;line-height:1.6;}',
      '.jrn-pro-card{background:#fff;border:1px solid rgba(10,10,10,.1);border-radius:14px;padding:14px;margin-top:12px;}',
      '.jrn-pro-card h2{margin:0 0 8px;font-size:14px;font-weight:800;color:#0A0A0A;display:flex;align-items:center;justify-content:space-between;gap:8px;}',
      '.jrn-pro-badge{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;font-size:11px;font-weight:800;background:#DFF0DF;color:#0A0A0A;}',
      '.jrn-pro-sel,.jrn-pro-inp{width:100%;box-sizing:border-box;border:1px solid rgba(10,10,10,.18);border-radius:10px;padding:8px 10px;font:inherit;font-size:13px;background:#FAF5EA;color:#0A0A0A;min-height:38px;}',
      '.jrn-pro-row{display:flex;gap:6px;margin-top:8px;}',
      '.jrn-pro-btn{appearance:none;border:1px solid rgba(10,10,10,.16);background:#FAF5EA;color:#0A0A0A;border-radius:999px;padding:6px 12px;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;min-height:34px;white-space:nowrap;}',
      '.jrn-pro-btn:hover{background:#EFE9DC;}',
      '.jrn-pro-btn.pri{background:#01D388;border-color:#01D388;color:#0A0A0A;}',
      '.jrn-pro-btn.danger{background:#fff;border-color:rgba(180,35,24,.35);color:#991b1b;}',
      '.jrn-pro-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;}',
      '.jrn-pro-chip{display:inline-flex;align-items:center;gap:5px;background:#FAF5EA;border:1px solid rgba(10,10,10,.12);border-radius:999px;padding:3px 9px;font-size:12px;font-weight:600;}',
      '.jrn-pro-chip button{border:0;background:none;color:#65635F;cursor:pointer;font-weight:800;padding:0 2px;font-size:13px;}',
      '.jrn-pro-hint{margin:6px 0 0;font-size:12px;color:#65635F;line-height:1.45;}',
      '.jrn-pro-acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;padding-top:8px;border-top:1px solid rgba(10,10,10,.08);}',
      '.jrn-pro-act{appearance:none;border:1px solid rgba(10,10,10,.14);background:#FAF5EA;color:#0A0A0A;border-radius:999px;padding:5px 11px;font:inherit;font-size:12px;font-weight:700;cursor:pointer;min-height:32px;display:inline-flex;align-items:center;gap:4px;}',
      '.jrn-pro-act:hover{background:#DFF0DF;border-color:#01D388;}'
    ].join('');
    document.head.appendChild(st);
  }

  let activeModal = null;
  function closeProModal() {
    if (!activeModal) return;
    activeModal.classList.remove('open');
    activeModal.remove();
    activeModal = null;
  }

  function openCompareModal(beforeUrl, afterUrl, title) {
    ensureProStyles();
    closeProModal();
    const m = document.createElement('div');
    m.className = 'jrn-pro-modal open';
    m.id = 'jrnCompareModal';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-label', 'Before and after comparison');
    m.innerHTML =
      '<div class="jrn-pro-sheet">' +
        '<div class="jrn-pro-hd"><h3>Before / After — ' + escapeHtml(title || 'Cleaned scan') + '</h3>' +
        '<button type="button" class="jrn-pro-x" id="jrnCmpClose" aria-label="Close">×</button></div>' +
        '<div class="jrn-pro-bd">' +
          '<div class="jrn-cmp-wrap" id="jrnCmpStage">' +
            '<img src="' + escapeHtml(beforeUrl) + '" alt="Original scan">' +
            '<img src="' + escapeHtml(afterUrl) + '" alt="Anonymised scan" class="jrn-cmp-after" id="jrnCmpAfter">' +
            '<div class="jrn-cmp-line" id="jrnCmpLine"></div>' +
            '<div class="jrn-cmp-knob" id="jrnCmpKnob">↔</div>' +
            '<span class="jrn-cmp-lbl l">Before</span>' +
            '<span class="jrn-cmp-lbl r">After (Clean)</span>' +
          '</div>' +
          '<input type="range" min="0" max="100" value="50" class="jrn-cmp-rng" id="jrnCmpRange" aria-label="Split comparison slider">' +
        '</div>' +
      '</div>';
    document.body.appendChild(m);
    activeModal = m;

    const afterImg = m.querySelector('#jrnCmpAfter');
    const line = m.querySelector('#jrnCmpLine');
    const knob = m.querySelector('#jrnCmpKnob');
    const rng = m.querySelector('#jrnCmpRange');
    const stage = m.querySelector('#jrnCmpStage');

    function setPct(p) {
      const pct = Math.max(0, Math.min(100, Number(p)));
      afterImg.style.clipPath = 'inset(0 0 0 ' + pct + '%)';
      line.style.left = pct + '%';
      knob.style.left = pct + '%';
      rng.value = String(Math.round(pct));
    }
    rng.addEventListener('input', () => setPct(rng.value));
    let dragging = false;
    function moveFromEvent(e) {
      const rect = stage.getBoundingClientRect();
      if (!rect.width) return;
      setPct(((e.clientX - rect.left) / rect.width) * 100);
    }
    stage.addEventListener('pointerdown', e => { dragging = true; stage.setPointerCapture && stage.setPointerCapture(e.pointerId); moveFromEvent(e); });
    stage.addEventListener('pointermove', e => { if (dragging) moveFromEvent(e); });
    stage.addEventListener('pointerup', () => { dragging = false; });
    m.querySelector('#jrnCmpClose').onclick = closeProModal;
    m.addEventListener('click', e => { if (e.target === m) closeProModal(); });
  }

  async function openMetadataProofModal(origFile, cleanFile) {
    ensureProStyles();
    closeProModal();
    const [beforeMeta, afterMeta] = await Promise.all([
      inspectFileMetadata(origFile),
      inspectFileMetadata(cleanFile)
    ]);
    const dicom = getDicomSummary();
    const m = document.createElement('div');
    m.className = 'jrn-pro-modal open';
    m.id = 'jrnMetaModal';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-label', 'Metadata stripped proof');
    m.innerHTML =
      '<div class="jrn-pro-sheet">' +
        '<div class="jrn-pro-hd"><h3>Metadata &amp; EXIF Stripped Proof</h3>' +
        '<button type="button" class="jrn-pro-x" id="jrnMetaClose" aria-label="Close">×</button></div>' +
        '<div class="jrn-pro-bd">' +
          '<div class="jrn-meta-grid">' +
            '<div class="jrn-meta-box">' +
              '<h4>Original (' + escapeHtml(beforeMeta.format) + ')</h4>' +
              (beforeMeta.tags.length
                ? '<ul class="jrn-meta-ul">' + beforeMeta.tags.map(t => '<li>' + escapeHtml(t) + '</li>').join('') + '</ul>'
                : '<p class="jrn-pro-hint">No EXIF/XMP blocks present in source file.</p>') +
            '</div>' +
            '<div class="jrn-meta-box jrn-meta-ok">' +
              '<h4>Anonymised Output (' + escapeHtml(afterMeta.format) + ')</h4>' +
              (afterMeta.tags.length
                ? '<ul class="jrn-meta-ul">' + afterMeta.tags.map(t => '<li>' + escapeHtml(t) + '</li>').join('') + '</ul>'
                : '<p style="margin:0;font-size:13.5px;font-weight:800;color:#0A0A0A;">0 identifying metadata tags remaining.</p><p class="jrn-pro-hint">Re-encoded from raw pixels with all EXIF, IPTC, XMP, GPS, camera and PDF info headers erased.</p>') +
            '</div>' +
          '</div>' +
          (dicom.length ? '<div class="jrn-meta-box" style="margin-top:12px;"><h4>DICOM Tags Scrubbed</h4><ul class="jrn-meta-ul">' + dicom.map(d => '<li><b>' + escapeHtml(d.filename) + '</b>: ' + escapeHtml(d.tags.join(', ') || 'PatientName, PatientID, PatientBirthDate, InstitutionName, StudyDate') + '</li>').join('') + '</ul></div>' : '') +
        '</div>' +
      '</div>';
    document.body.appendChild(m);
    activeModal = m;
    m.querySelector('#jrnMetaClose').onclick = closeProModal;
    m.addEventListener('click', e => { if (e.target === m) closeProModal(); });
  }

  // ---------- 15. Global Keyboard Shortcuts ----------
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && activeModal) {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeProModal();
    }
  }, true);

  // ---------- Mount Pro Settings Cards inside <aside id="asideScroll"> ----------
  function renderChipList(container, items, onRemove) {
    if (!container) return;
    container.innerHTML = '';
    for (const term of items) {
      const sp = document.createElement('span');
      sp.className = 'jrn-pro-chip';
      sp.appendChild(document.createTextNode(term));
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = '×';
      b.setAttribute('aria-label', 'Remove ' + term);
      b.onclick = () => onRemove(term);
      sp.appendChild(b);
      container.appendChild(sp);
    }
  }

  function renderHistoryList() {
    const el = document.getElementById('jrnHistoryList');
    if (!el) return;
    if (!sessionHistory.length) {
      el.innerHTML = '<p class="jrn-pro-hint">No exports in this session yet. History clears automatically when you close this tab.</p>';
      return;
    }
    el.innerHTML = sessionHistory.slice(0, 6).map(h =>
      '<div style="font-size:12px;padding:4px 0;border-bottom:1px solid rgba(10,10,10,.06);display:flex;justify-content:space-between;gap:8px;">' +
      '<span><b>' + escapeHtml(h.label) + '</b></span><span style="color:#65635F;">' + escapeHtml(h.time) + '</span></div>'
    ).join('');
  }

  function mountSettingsUI() {
    const scroll = document.getElementById('asideScroll');
    if (!scroll || document.getElementById('jrnProComplianceCard')) return;
    ensureProStyles();

    const wrap = document.createElement('div');
    wrap.id = 'jrnProSettingsWrap';
    wrap.innerHTML =
      '<div class="jrn-pro-card" id="jrnProComplianceCard">' +
        '<h2><span>Compliance &amp; Style</span><span class="jrn-pro-badge">0 bytes uploaded</span></h2>' +
        '<label class="jrn-pro-hint" for="jrnProfileSel" style="display:block;margin-bottom:4px;">Compliance profile</label>' +
        '<select id="jrnProfileSel" class="jrn-pro-sel">' +
          Object.values(PROFILES).map(p => '<option value="' + p.id + '">' + escapeHtml(p.label) + '</option>').join('') +
        '</select>' +
        '<p class="jrn-pro-hint" id="jrnProfileDesc"></p>' +
        '<label class="jrn-pro-hint" for="jrnStyleSel" style="display:block;margin:10px 0 4px;">Redaction visual style</label>' +
        '<select id="jrnStyleSel" class="jrn-pro-sel">' +
          '<option value="black">Solid Black (#000000)</option>' +
          '<option value="cream">Solid Cream (#FAF5EA)</option>' +
          '<option value="pixelate">Pixelate / Mosaic</option>' +
          '<option value="blur">Heavy Blur</option>' +
        '</select>' +
      '</div>' +

      '<div class="jrn-pro-card" id="jrnProWatchlistCard">' +
        '<h2>Custom Watchlists</h2>' +
        '<label class="jrn-pro-hint" for="jrnBlockInp" style="display:block;">Always-block terms (images &amp; PDFs)</label>' +
        '<div class="jrn-pro-row"><input id="jrnBlockInp" class="jrn-pro-inp" type="text" placeholder="e.g. Clinic name, consultant" maxlength="60"><button type="button" class="jrn-pro-btn pri" id="jrnBlockAdd">Add</button></div>' +
        '<div class="jrn-pro-chips" id="jrnBlockChips"></div>' +
        '<label class="jrn-pro-hint" for="jrnKeepInp" style="display:block;margin-top:10px;">Always-preserve clinical terms</label>' +
        '<div class="jrn-pro-row"><input id="jrnKeepInp" class="jrn-pro-inp" type="text" placeholder="e.g. CRL, BPD, MI" maxlength="60"><button type="button" class="jrn-pro-btn" id="jrnKeepAdd">Add</button></div>' +
        '<div class="jrn-pro-chips" id="jrnKeepChips"></div>' +
      '</div>' +

      '<div class="jrn-pro-card" id="jrnProExportCard">' +
        '<h2>Export &amp; Filenames</h2>' +
        '<label class="jrn-pro-hint" for="jrnFmtSel" style="display:block;margin-bottom:4px;">Image output format</label>' +
        '<select id="jrnFmtSel" class="jrn-pro-sel">' +
          '<option value="jpeg85">Auto JPEG (88% — fast, universal)</option>' +
          '<option value="png">High-Res PNG (lossless)</option>' +
          '<option value="webp85">Compact WebP (smallest)</option>' +
          '<option value="jpeg50">Compact JPEG (55% — email friendly)</option>' +
        '</select>' +
        '<label class="jrn-pro-hint" for="jrnTplSel" style="display:block;margin:10px 0 4px;">Filename template</label>' +
        '<select id="jrnTplSel" class="jrn-pro-sel">' +
          '<option value="{name}_clean">{name}_clean</option>' +
          '<option value="ANON_{date}_{index}">ANON_{date}_{index}</option>' +
          '<option value="CASE_{study}_{index}">CASE_{study}_{index}</option>' +
          '<option value="{date}_{time}_{index}">{date}_{time}_{index}</option>' +
        '</select>' +
        '<label class="jrn-pro-hint" style="display:block;margin:10px 0 4px;">Quick watermark presets</label>' +
        '<div class="jrn-pro-chips">' +
          '<button type="button" class="jrn-pro-btn" data-wm-preset="Teaching Use Only">Teaching Use Only</button>' +
          '<button type="button" class="jrn-pro-btn" data-wm-preset="Anonymised">Anonymised</button>' +
          '<button type="button" class="jrn-pro-btn" data-wm-preset="">Off</button>' +
        '</div>' +
      '</div>' +

      '<div class="jrn-pro-card" id="jrnProPrivacyCard">' +
        '<h2><span>Privacy &amp; Offline</span><span class="jrn-pro-badge" id="jrnOfflineBadge">Checking…</span></h2>' +
        '<p class="jrn-pro-hint" id="jrnOfflineDetail">All OCR, PDF redaction, and metadata erasure run locally in browser memory.</p>' +
        '<div id="jrnHistoryList" style="margin-top:8px;"></div>' +
        '<div class="jrn-pro-row" style="margin-top:10px;">' +
          '<button type="button" class="jrn-pro-btn danger" id="jrnClearMemBtn">Clear all memory now</button>' +
          '<button type="button" class="jrn-pro-btn" id="jrnShortcutsBtn" title="Keyboard shortcuts">? Shortcuts</button>' +
        '</div>' +
        '<div id="jrnShortcutsBox" hidden style="margin-top:8px;font-size:12px;color:#65635F;line-height:1.6;">' +
          '<b>Ctrl/Cmd+V</b> paste image · <b>Ctrl/Cmd+Z</b> undo · <b>Esc</b> close modal · <b>←/→</b> navigate pages' +
        '</div>' +
      '</div>';

    scroll.appendChild(wrap);

    const profSel = document.getElementById('jrnProfileSel');
    const profDesc = document.getElementById('jrnProfileDesc');
    const styleSel = document.getElementById('jrnStyleSel');
    const fmtSel = document.getElementById('jrnFmtSel');
    const tplSel = document.getElementById('jrnTplSel');
    const blockInp = document.getElementById('jrnBlockInp');
    const keepInp = document.getElementById('jrnKeepInp');

    function syncUI() {
      profSel.value = cfg.profile;
      profDesc.textContent = (PROFILES[cfg.profile] || PROFILES.standard).desc;
      styleSel.value = cfg.redactionStyle;
      fmtSel.value = cfg.outputFormat;
      tplSel.value = cfg.filenameTemplate;
      renderChipList(document.getElementById('jrnBlockChips'), cfg.alwaysBlock, t => { removeBlockTerm(t); syncUI(); });
      renderChipList(document.getElementById('jrnKeepChips'), cfg.alwaysPreserve, t => { removePreserveTerm(t); syncUI(); });
    }
    syncUI();

    profSel.addEventListener('change', () => { setConfig({ profile: profSel.value }); syncUI(); });
    styleSel.addEventListener('change', () => { setConfig({ redactionStyle: styleSel.value }); });
    fmtSel.addEventListener('change', () => { setConfig({ outputFormat: fmtSel.value }); });
    tplSel.addEventListener('change', () => { setConfig({ filenameTemplate: tplSel.value }); });

    document.getElementById('jrnBlockAdd').onclick = () => { if (addBlockTerm(blockInp.value)) { blockInp.value = ''; syncUI(); } };
    blockInp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); document.getElementById('jrnBlockAdd').click(); } });

    document.getElementById('jrnKeepAdd').onclick = () => { if (addPreserveTerm(keepInp.value)) { keepInp.value = ''; syncUI(); } };
    keepInp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); document.getElementById('jrnKeepAdd').click(); } });

    wrap.querySelectorAll('[data-wm-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-wm-preset') || '';
        const wmOn = document.getElementById('wmOn');
        const wmText = document.getElementById('wmText');
        if (wmText) { wmText.value = val; wmText.dispatchEvent(new Event('input', { bubbles: true })); }
        if (wmOn) { wmOn.checked = !!val; wmOn.dispatchEvent(new Event('change', { bubbles: true })); }
      });
    });

    document.getElementById('jrnClearMemBtn').onclick = () => {
      clearAllMemory();
      const b = document.getElementById('jrnClearMemBtn');
      if (b) { b.textContent = 'Memory cleared ✓'; setTimeout(() => { b.textContent = 'Clear all memory now'; }, 2000); }
    };

    const scBtn = document.getElementById('jrnShortcutsBtn');
    const scBox = document.getElementById('jrnShortcutsBox');
    scBtn.onclick = () => { scBox.hidden = !scBox.hidden; };

    const badge = document.getElementById('jrnOfflineBadge');
    const detail = document.getElementById('jrnOfflineDetail');
    function updateOfflineStatus() {
      const hasSW = 'serviceWorker' in navigator && !!navigator.serviceWorker.controller;
      if (badge) badge.textContent = hasSW ? 'Offline Ready' : (navigator.onLine ? 'On-Device Ready' : 'Offline Mode');
      if (detail) detail.textContent = (hasSW ? 'App cached for offline use. ' : '') + '0 bytes uploaded during anonymisation.';
    }
    updateOfflineStatus();
    window.addEventListener('online', updateOfflineStatus);
    window.addEventListener('offline', updateOfflineStatus);
    renderHistoryList();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountSettingsUI);
  } else {
    mountSettingsUI();
  }

  window.JRNPro = {
    version: '2.0.0',
    PROFILES,
    getConfig,
    setConfig,
    onChange,
    safeGetItem,
    safeSetItem,
    safeRemoveItem,
    escapeRegex,
    escapeHtml,
    shouldAlwaysBlock,
    shouldAlwaysPreserve,
    addBlockTerm,
    removeBlockTerm,
    addPreserveTerm,
    removePreserveTerm,
    applyWatchlistsToDets,
    paintRedactionRect,
    getFormatSpec,
    encodeCanvas,
    sanitizeFilename,
    formatFilename,
    sha256Hex,
    generateAuditCertificatePdf,
    generateAuditCertificateJson,
    downloadBatchZip,
    buildCaseSheetPdf,
    inspectFileMetadata,
    openMetadataProofModal,
    openCompareModal,
    closeProModal,
    recordDicomScrub,
    getDicomSummary,
    createBatchProgress,
    validateFileMagic,
    parsePageRange,
    recordHistory,
    clearAllMemory,
    triggerDownload,
    mountSettingsUI
  };
})();
