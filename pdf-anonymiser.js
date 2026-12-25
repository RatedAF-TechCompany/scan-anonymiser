/* JustRemoveNames — 100% On-Device GDPR PDF Anonymiser (pdf-anonymiser.js)
   True irreversible redaction (GDPR Art. 4(5) / Recital 26):
   - Extracts digital text coordinates via local pdf.js (vendor/pdf/pdf.min.js)
   - Falls back to local on-device Tesseract OCR for scanned / image-only PDF pages
   - Detects structured clinical/letter PII, universal GDPR identifiers, titled names,
     address blocks, letterheads, and propagates harvested names across all pages
   - Preserves clinical measurements & ultrasound indices unless "Black out all text" is ON
   - Rasterizes each page to a flat canvas, burns solid #000000 redactions into pixels,
     adds the subtle corner brand mark, and rebuilds a brand-new flat PDF via local pdf-lib
     with ALL metadata, hidden text layers, forms, annotations, and dates wiped.
*/
(() => {
  'use strict';

  const MAX_PAGES = 50;
  const MAX_EDGE = 2200;
  const RENDER_SCALE = 2.0;
  const BRAND_WM = 'justremovenames.com';

  // Common English & medical words that must never be propagated as person names
  const STOPWORDS = new Set([
    'the','and','for','with','from','that','this','have','has','had','was','were','are','not','but','you','your',
    'she','her','his','him','they','them','their','our','its','all','any','can','may','will','would','should',
    'been','being','also','into','onto','over','under','within','without','about','after','before','during',
    'between','through','above','below','each','other','some','such','than','then','there','these','those',
    'very','well','more','most','much','only','same','both','here','when','where','which','while','who','whom',
    'dear','sincerely','faithfully','regards','kind','best','yours','thank','thanks','please','note','notes',
    'patient','name','surname','forename','first','last','full','birth','date','dob','nhs','number','hospital',
    'clinic','trust','foundation','medical','centre','center','health','surgery','practice','department','dept',
    'unit','ward','site','location','facility','service','services','radiology','obstetric','obstetrics',
    'gynaecology','gynecology','ultrasound','sonography','sonographer','consultant','doctor','physician',
    'clinician','practitioner','operator','referrer','referring','general','report','reported','letter',
    'referral','summary','findings','impression','conclusion','comment','comments','history','clinical',
    'indication','technique','procedure','examination','exam','scan','scans','page','pages','continued','cont',
    'normal','abnormal','unremarkable','clear','seen','visible','present','absent','single','live','intrauterine',
    'pregnancy','fetal','fetus','foetal','foetus','heart','rate','activity','placenta','anterior','posterior',
    'fundal','low','lying','fluid','amniotic','volume','liquor','cervix','cervical','length','uterus','uterine',
    'ovary','ovaries','right','left','bilateral','pelvic','pelvis','abdomen','abdominal','transabdominal',
    'transvaginal','anatomy','biometry','growth','measurements','measurement','estimated','weight','gestation',
    'gestational','age','weeks','week','days','day','months','month','years','year','old','male','female',
    'head','skull','brain','spine','thorax','chest','stomach','bladder','kidneys','kidney','limbs','femur',
    'humerus','cord','vessels','three','two','one','four','five','six','seven','eight','nine','ten',
    'follow','review','appointment','routine','urgent','repeat','further','assessment','management','advice',
    'addressed','address','postcode','telephone','phone','mobile','email','fax','contact','reference','ref',
    'signed','dictated','verified','authorised','authorized','performed','copy','copies','confidential',
    'private','england','scotland','wales','ireland','united','kingdom','london','bristol','exeter','manchester',
    'birmingham','leeds','liverpool','sheffield','newcastle','oxford','cambridge','cardiff','edinburgh','glasgow',
    'road','street','avenue','lane','close','drive','way','crescent','place','court','square','park','hill',
    'house','building','floor','suite','room','north','south','east','west','high','main','new','old',
    'january','february','march','april','may','june','july','august','september','october','november','december',
    'jan','feb','mar','apr','jun','jul','aug','sep','sept','oct','nov','dec',
    'monday','tuesday','wednesday','thursday','friday','saturday','sunday',
    'crl','bpd','afi','dvp','efw','fhr','tis','tib','tic','psv','edv','mmhg','bpm','kpa','lmp','edd'
  ]);

  // Pure clinical measurement / ultrasound index guard (preserved unless allText is ON)
  const CLINICAL_MEAS_RE = /^\s*(?:CRL|BPD|HC|AC|FL|HL|TCD|EFW|GA|AFI|DVP|SDP|MI|TIs|TIb|TIc|BP|HR|FHR|NT|PI|RI|PSV|EDV|S\/D|LMP|EDD|BMI|SpO2|Temp|RR|Hb|WBC|CRP|eGFR)\b[\s:=]*[\d.,\/+\-]+\s*(?:mm|cm|m|ml|mL|mg|g|kg|bpm|mmHg|kPa|%|wks?|weeks?|days?|d|w|\+\d+)?\s*$/i;
  const PURE_UNIT_RE = /^\s*\d+(?:\.\d+)?(?:\s*\+\s*\d+)?\s*(?:mm|cm|ml|mL|mg|g|kg|bpm|mmHg|kPa|%|wks?|weeks?|days?)\s*$/i;

  // Structured PII labels (name-bearing vs general PII vs address)
  const NAME_LABELS = [
    'Patient\\s+Name', 'Full\\s+Name', 'Patient', 'Name', 'Surname', 'Forename', 'First\\s+Name', 'Last\\s+Name',
    'Maiden\\s+Name', 'G\\.?P\\.?', 'General\\s+Practitioner', 'Referrer', 'Referring\\s+(?:Clinician|Doctor|Physician|GP)',
    'Referred\\s+[Bb]y', 'Consultant', 'Sonographer', 'Clinician', 'Practitioner', 'Operator',
    'Performed\\s+[Bb]y', 'Reported\\s+[Bb]y', 'Authorised\\s+[Bb]y', 'Authorized\\s+[Bb]y',
    'Verified\\s+[Bb]y', 'Signed(?:\\s+[Bb]y)?', 'Dictated\\s+[Bb]y'
  ];
  const ADDRESS_LABELS = ['Home\\s+Address', 'Postal\\s+Address', 'Patient\\s+Address', 'Address'];
  const OTHER_PII_LABELS = [
    'D\\.?O\\.?B\\.?', 'Date\\s+of\\s+Birth', 'Birth\\s+Date', 'Born',
    'NHS\\s+(?:No\\.?|Number|#)', 'Hospital\\s+(?:No\\.?|Number)', 'Hosp\\.?\\s*No\\.?',
    'MRN', 'Medical\\s+Record(?:\\s+No\\.?|\\s+Number)?', 'CHI(?:\\s+No\\.?|\\s+Number)?',
    'PAS(?:\\s+No\\.?|\\s+Number)?', 'Unit\\s+No\\.?', 'Patient\\s+ID', 'ID\\s+No\\.?',
    'Postcode', 'Post\\s+Code', 'ZIP(?:\\s+Code)?',
    'Tel(?:ephone)?(?:\\s+No\\.?)?', 'Phone(?:\\s+No\\.?)?', 'Mobile(?:\\s+No\\.?)?', 'Mob\\.?', 'Fax', 'Contact(?:\\s+No\\.?)?',
    'E-?mail(?:\\s+Address)?',
    'Clinic', 'Hospital', 'Trust', 'Practice', 'Surgery', 'Department', 'Dept\\.?', 'Facility', 'Site', 'Location', 'Ward',
    'Our\\s+Ref\\.?', 'Your\\s+Ref\\.?', 'Ref(?:erence)?(?:\\s+No\\.?)?',
    'National\\s+Insurance(?:\\s+No\\.?)?', 'NI\\s+No\\.?', 'NINO', 'SSN',
    'Account\\s+No\\.?', 'Policy\\s+No\\.?', 'Episode\\s+No\\.?', 'Accession\\s+No\\.?',
    'Scan\\s+Date', 'Exam(?:ination)?\\s+Date', 'Date\\s+of\\s+(?:Scan|Exam(?:ination)?)',
    'Report\\s+Date', 'Letter\\s+Date', 'Appointment\\s+Date', 'Date'
  ];

  const ALL_LABELS_SRC = [...NAME_LABELS, ...ADDRESS_LABELS, ...OTHER_PII_LABELS].join('|');
  const LABEL_VALUE_RE = new RegExp('^\\s*(' + ALL_LABELS_SRC + ')\\s*[:\\-]\\s*(.*)$', 'i');
  const LABEL_ONLY_RE = new RegExp('^\\s*(' + ALL_LABELS_SRC + ')\\s*[:\\-]?\\s*$', 'i');
  const IS_NAME_LABEL_RE = new RegExp('^(?:' + NAME_LABELS.join('|') + ')$', 'i');
  const IS_ADDR_LABEL_RE = new RegExp('^(?:' + ADDRESS_LABELS.join('|') + ')$', 'i');

  // Universal PII regexes (global)
  const NHS_NUM_RE = /\b\d{3}[\s-]\d{3}[\s-]\d{4}\b/g;
  const UK_POSTCODE_RE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/g;
  const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
  const PHONE_RE = /(?:\+44\s?(?:\(0\)\s?)?|\b0)(?:[1-9]\d{1,4}[\s-]?\d{3,4}[\s-]?\d{3,4}|\d{9,10})\b|\+\d{1,3}[\s-]?(?:\(?\d{2,4}\)?[\s-]?){2,4}\d{2,4}\b/g;
  const UK_NINO_RE = /\b[A-CEGHJ-PR-TW-Z]{2}\s?\d{2}\s?\d{2}\s?\d{2}\s?[A-D]\b/gi;
  const US_SSN_RE = /\b\d{3}-\d{2}-\d{4}\b/g;
  const URL_RE = /\b(?:https?:\/\/|www\.)[^\s,;)]+/gi;
  const DATE_NUM_RE = /\b\d{1,2}[\/\-.]\d{1,2}[\/\-.](?:19|20)\d{2}\b/g;
  const DATE_WORD_RE = /\b\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(?:19|20)\d{2}\b/gi;

  // Titled / saluted names in prose
  const SALUTATION_RE = /\b(?:Dear|Re:|cc:|Attn:|Attention:)\s*(?:(Mr|Mrs|Ms|Miss|Dr|Prof|Professor|Mx)\.?\s+)?([A-Z][a-zA-Z'\-]+(?:\s+[A-Z][a-zA-Z'\-]+){0,3})/g;
  const TITLED_NAME_RE = /\b(?:Mr|Mrs|Ms|Miss|Dr|Prof|Professor|Mx)\.?\s+([A-Z][a-zA-Z'\-]+(?:\s+[A-Z][a-zA-Z'\-]+){0,2})/g;
  const SIGNOFF_RE = /^\s*(?:Yours\s+(?:sincerely|faithfully)|Kind\s+regards|Best\s+regards|With\s+kind\s+regards|Warm\s+regards|Many\s+thanks)\s*,?\s*$/i;
  const LETTERHEAD_KW_RE = /\b(?:NHS\s+(?:Foundation\s+)?Trust|Hospital|Clinic|Medical\s+Centre|Health\s+Centre|Surgery|Practice|Imaging\s+Centre|Diagnostics|Ultrasound\s+Centre|Road|Street|Avenue|Lane|Close|Drive|Crescent|Square|Terrace)\b/i;
  const CLINICAL_HEADING_RE = /^\s*(?:Clinical\s+(?:Details|History|Findings|Summary)|Findings|Ultrasound\s+Findings|Biometry|Measurements|Anatomy|Impression|Conclusion|Summary|Comments|Recommendations|Plan|History|Indication)\s*:?\s*$/i;

  // ---------- Lazy local library loader (zero external CDNs) ----------
  let libsReady = null;
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-jrn-src="' + src + '"]');
      if (existing && existing.dataset.loaded === '1') { resolve(); return; }
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.dataset.jrnSrc = src;
      s.onload = () => { s.dataset.loaded = '1'; resolve(); };
      s.onerror = () => reject(new Error('Failed to load local library: ' + src));
      document.head.appendChild(s);
    });
  }
  function ensureLibs() {
    if (libsReady) return libsReady;
    libsReady = Promise.all([
      window.pdfjsLib ? Promise.resolve() : loadScript('vendor/pdf/pdf.min.js'),
      window.PDFLib ? Promise.resolve() : loadScript('vendor/pdf/pdf-lib.min.js')
    ]).then(() => {
      if (!window.pdfjsLib || !window.PDFLib) throw new Error('PDF libraries failed to initialise.');
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf/pdf.worker.min.js';
    }).catch(err => { libsReady = null; throw err; });
    return libsReady;
  }

  // ---------- Helpers ----------
  function isPdfFile(f) {
    if (!f) return false;
    const n = (f.name || '').toLowerCase(), t = (f.type || '').toLowerCase();
    return t === 'application/pdf' || /\.pdf$/.test(n);
  }
  function cleanOutputName(origName) {
    if (window.JRNPro && typeof window.JRNPro.formatFilename === 'function') {
      return window.JRNPro.formatFilename(origName || 'document.pdf', 0, 'pdf');
    }
    const base = String(origName || 'document').replace(/\.pdf$/i, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'document';
    return base + '-anonymised.pdf';
  }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  // Harvest candidate person name tokens for cross-document propagation
  function harvestNames(text, bag) {
    if (!text) return;
    const cleaned = String(text)
      .replace(/\b(?:Mr|Mrs|Ms|Miss|Dr|Prof|Professor|Mx|MD|MBBS|FRCOG|MRCOG|BSc|MSc|PhD|DMU|HCPC)\.?\b/gi, ' ')
      .replace(/[^A-Za-z'\-\s]/g, ' ');
    const tokens = cleaned.split(/\s+/).filter(Boolean);
    for (const tok of tokens) {
      const clean = tok.replace(/^['\-]+|['\-]+$/g, '');
      if (clean.length < 3) continue;
      if (!/^[A-Z]/.test(clean)) continue;
      const low = clean.toLowerCase();
      if (STOPWORDS.has(low)) continue;
      bag.add(low);
    }
  }

  // ---------- Extract normalized text items from PDF.js textContent ----------
  function extractItems(textContent, viewport) {
    const W = viewport.width, H = viewport.height;
    const Util = window.pdfjsLib.Util;
    const items = [];
    for (const it of (textContent && textContent.items) || []) {
      const str = typeof it.str === 'string' ? it.str : '';
      if (!str || !str.trim()) continue;
      const tx = Util.transform(viewport.transform, it.transform);
      const fontH = Math.max(4, Math.hypot(tx[2], tx[3]) || Math.hypot(tx[0], tx[1]) || (it.height || 10) * viewport.scale);
      const rawW = (typeof it.width === 'number' && it.width > 0) ? it.width * viewport.scale : Math.max(str.length * fontH * 0.52, fontH * 0.5);
      const xPx = tx[4];
      const yPx = tx[5] - fontH * 0.90;
      const hPx = fontH * 1.18;
      items.push({
        str,
        x: clamp01(xPx / W),
        y: clamp01(yPx / H),
        w: clamp01(Math.min(rawW, W - Math.max(0, xPx)) / W),
        h: clamp01(hPx / H),
        xPx, yPx, wPx: rawW, hPx, fontH
      });
    }
    return items;
  }

  // ---------- Group items into lines & column segments ----------
  function buildLinesAndSegments(items, pageW) {
    if (!items.length) return [];
    const sorted = items.slice().sort((a, b) => (a.yPx - b.yPx) || (a.xPx - b.xPx));
    const lines = [];
    for (const it of sorted) {
      const cy = it.yPx + it.hPx * 0.5;
      let target = null;
      for (let i = lines.length - 1; i >= Math.max(0, lines.length - 6); i--) {
        const ln = lines[i];
        const tol = Math.max(ln.fontH, it.fontH) * 0.55;
        if (Math.abs(cy - ln.cy) <= tol) { target = ln; break; }
      }
      if (!target) {
        lines.push({ cy, fontH: it.fontH, items: [it] });
      } else {
        target.items.push(it);
        target.cy = (target.cy * (target.items.length - 1) + cy) / target.items.length;
        target.fontH = Math.max(target.fontH, it.fontH);
      }
    }
    lines.sort((a, b) => a.cy - b.cy);

    for (const ln of lines) {
      ln.items.sort((a, b) => a.xPx - b.xPx);
      const segs = [];
      let cur = null;
      for (const it of ln.items) {
        if (!cur) {
          cur = { items: [it] };
          segs.push(cur);
        } else {
          const prev = cur.items[cur.items.length - 1];
          const gap = it.xPx - (prev.xPx + prev.wPx);
          const colThresh = Math.max(ln.fontH * 2.4, pageW * 0.045);
          if (gap > colThresh) {
            cur = { items: [it] };
            segs.push(cur);
          } else {
            cur.items.push(it);
          }
        }
      }
      for (const seg of segs) {
        let text = '';
        const map = [];
        for (let i = 0; i < seg.items.length; i++) {
          const it = seg.items[i];
          if (i > 0) {
            const prev = seg.items[i - 1];
            const gap = it.xPx - (prev.xPx + prev.wPx);
            if (gap > Math.max(1.5, it.fontH * 0.16) && !text.endsWith(' ') && !it.str.startsWith(' ')) {
              text += ' ';
            }
          }
          const start = text.length;
          text += it.str;
          map.push({ item: it, start, end: text.length });
        }
        seg.text = text;
        seg.map = map;
        seg.x = Math.min(...seg.items.map(i => i.x));
        seg.y = Math.min(...seg.items.map(i => i.y));
        const x1 = Math.max(...seg.items.map(i => i.x + i.w));
        const y1 = Math.max(...seg.items.map(i => i.y + i.h));
        seg.w = x1 - seg.x;
        seg.h = y1 - seg.y;
        seg.line = ln;
      }
      ln.segs = segs;
      ln.y = Math.min(...segs.map(s => s.y));
      ln.h = Math.max(...segs.map(s => s.y + s.h)) - ln.y;
    }
    return lines;
  }

  // Offscreen canvas for accurate proportional font glyph-width slicing
  let _mCtx = null;
  function measureWidthRatio(fullStr, subStart, subEnd) {
    if (!fullStr) return [0, 1];
    if (subStart <= 0 && subEnd >= fullStr.length) return [0, 1];
    try {
      if (!_mCtx) {
        const mc = document.createElement('canvas');
        _mCtx = mc.getContext('2d');
        _mCtx.font = '100px Helvetica, Arial, sans-serif';
      }
      const total = _mCtx.measureText(fullStr).width;
      if (total > 0) {
        const w0 = subStart > 0 ? _mCtx.measureText(fullStr.slice(0, subStart)).width : 0;
        const w1 = subEnd < fullStr.length ? _mCtx.measureText(fullStr.slice(0, subEnd)).width : total;
        return [clamp01(w0 / total), clamp01(w1 / total)];
      }
    } catch {}
    const len = Math.max(1, fullStr.length);
    return [clamp01(subStart / len), clamp01(subEnd / len)];
  }

  // Convert a [start, end) character slice of a segment into a normalized bounding box
  function sliceBox(seg, start, end) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const m of seg.map) {
      const ovStart = Math.max(start, m.start);
      const ovEnd = Math.min(end, m.end);
      if (ovEnd <= ovStart) continue;
      const [f0, f1] = measureWidthRatio(m.item.str, ovStart - m.start, ovEnd - m.start);
      const ix0 = m.item.x + m.item.w * f0;
      const ix1 = m.item.x + m.item.w * f1;
      if (ix0 < x0) x0 = ix0;
      if (m.item.y < y0) y0 = m.item.y;
      if (ix1 > x1) x1 = ix1;
      if (m.item.y + m.item.h > y1) y1 = m.item.y + m.item.h;
    }
    if (!isFinite(x0) || x1 <= x0 || y1 <= y0) return null;
    return { x: clamp01(x0), y: clamp01(y0), w: clamp01(x1 - x0), h: clamp01(y1 - y0) };
  }

  function isClinicalMeasurement(txt) {
    const t = String(txt || '').trim();
    if (!t) return false;
    return CLINICAL_MEAS_RE.test(t) || PURE_UNIT_RE.test(t);
  }

  // ---------- Layer 1 PII Detection across all pages ----------
  function detectPiiAllPages(pages, opts) {
    const allText = !!(opts && opts.allText);
    const harvested = new Set();

    // Pass 1: Per-page structured fields, universal PII, salutations, addresses, letterheads
    for (let pi = 0; pi < pages.length; pi++) {
      const pg = pages[pi];
      const boxes = [];
      const addBox = (b, reason, text) => {
        if (!b || b.w <= 0 || b.h <= 0) return;
        if (!allText && text && isClinicalMeasurement(text)) return;
        boxes.push({ x: b.x, y: b.y, w: b.w, h: b.h, on: true, reason, text: text || '', manual: false });
      };

      const lines = pg.lines;

      if (allText) {
        for (const it of pg.items) {
          boxes.push({ x: it.x, y: it.y, w: it.w, h: it.h, on: true, reason: 'all-text', text: it.str, manual: false });
        }
        pg.boxes = mergeBoxes(boxes);
        continue;
      }

      const addrContinuationLines = new Set();
      let afterSignoff = 0;

      for (let li = 0; li < lines.length; li++) {
        const ln = lines[li];

        // Signature block continuation lines
        if (afterSignoff > 0) {
          const lineText = ln.segs.map(s => s.text).join(' ').trim();
          if (lineText && !CLINICAL_HEADING_RE.test(lineText) && lineText.length < 65) {
            for (const seg of ln.segs) {
              if (!isClinicalMeasurement(seg.text)) {
                addBox({ x: seg.x, y: seg.y, w: seg.w, h: seg.h }, 'signature', seg.text);
                harvestNames(seg.text, harvested);
              }
            }
            afterSignoff--;
          } else {
            afterSignoff = 0;
          }
        }

        const fullLineText = ln.segs.map(s => s.text).join(' ').trim();
        if (SIGNOFF_RE.test(fullLineText)) {
          afterSignoff = 2;
        }

        for (let si = 0; si < ln.segs.length; si++) {
          const seg = ln.segs[si];
          const txt = seg.text;

          // 1) Structured label + value in same segment
          const lv = LABEL_VALUE_RE.exec(txt);
          if (lv) {
            const label = lv[1];
            const val = (lv[2] || '').trim();
            if (val) {
              const valIdx = txt.indexOf(val, txt.indexOf(label) + label.length);
              if (valIdx >= 0) {
                addBox(sliceBox(seg, valIdx, valIdx + val.length), 'field:' + label.toLowerCase(), val);
              }
              if (IS_NAME_LABEL_RE.test(label)) harvestNames(val, harvested);
              if (IS_ADDR_LABEL_RE.test(label)) {
                markAddressContinuation(lines, li, seg.x, addrContinuationLines, addBox);
              }
            } else if (si + 1 < ln.segs.length) {
              const nextSeg = ln.segs[si + 1];
              if (!LABEL_VALUE_RE.test(nextSeg.text) && !LABEL_ONLY_RE.test(nextSeg.text) && !isClinicalMeasurement(nextSeg.text)) {
                addBox({ x: nextSeg.x, y: nextSeg.y, w: nextSeg.w, h: nextSeg.h }, 'field:' + label.toLowerCase(), nextSeg.text);
                if (IS_NAME_LABEL_RE.test(label)) harvestNames(nextSeg.text, harvested);
                if (IS_ADDR_LABEL_RE.test(label)) {
                  markAddressContinuation(lines, li, nextSeg.x, addrContinuationLines, addBox);
                }
              }
            }
          } else {
            const lo = LABEL_ONLY_RE.exec(txt);
            if (lo && si + 1 < ln.segs.length) {
              const label = lo[1];
              const nextSeg = ln.segs[si + 1];
              if (!LABEL_VALUE_RE.test(nextSeg.text) && !LABEL_ONLY_RE.test(nextSeg.text) && !isClinicalMeasurement(nextSeg.text)) {
                addBox({ x: nextSeg.x, y: nextSeg.y, w: nextSeg.w, h: nextSeg.h }, 'field:' + label.toLowerCase(), nextSeg.text);
                if (IS_NAME_LABEL_RE.test(label)) harvestNames(nextSeg.text, harvested);
                if (IS_ADDR_LABEL_RE.test(label)) {
                  markAddressContinuation(lines, li, nextSeg.x, addrContinuationLines, addBox);
                }
              }
            }
          }

          // 2) Universal GDPR PII patterns anywhere in segment
          const regexChecks = [
            [NHS_NUM_RE, 'nhs-number'],
            [EMAIL_RE, 'email'],
            [PHONE_RE, 'phone'],
            [UK_NINO_RE, 'nino'],
            [US_SSN_RE, 'ssn'],
            [DATE_NUM_RE, 'date'],
            [DATE_WORD_RE, 'date']
          ];
          for (const [re, reason] of regexChecks) {
            re.lastIndex = 0;
            let m;
            while ((m = re.exec(txt)) !== null) {
              addBox(sliceBox(seg, m.index, m.index + m[0].length), reason, m[0]);
            }
          }

          URL_RE.lastIndex = 0;
          let um;
          while ((um = URL_RE.exec(txt)) !== null) {
            if (!/justremovenames\.com/i.test(um[0])) {
              addBox(sliceBox(seg, um.index, um.index + um[0].length), 'url', um[0]);
            }
          }

          // UK Postcodes (+ backtrack postal address lines directly above)
          UK_POSTCODE_RE.lastIndex = 0;
          let pm;
          while ((pm = UK_POSTCODE_RE.exec(txt)) !== null) {
            addBox(sliceBox(seg, pm.index, pm.index + pm[0].length), 'postcode', pm[0]);
            if (txt.length < 70 && !isClinicalMeasurement(txt)) {
              addBox({ x: seg.x, y: seg.y, w: seg.w, h: seg.h }, 'address-line', txt);
              backtrackAddressBlock(lines, li, seg.x, addBox, harvested);
            }
          }

          // 3) Titled & saluted names in prose
          SALUTATION_RE.lastIndex = 0;
          let sm;
          while ((sm = SALUTATION_RE.exec(txt)) !== null) {
            const namePart = sm[2];
            const titlePart = sm[1] ? sm[1] + ' ' : '';
            const fullTarget = titlePart + namePart;
            const idx = txt.indexOf(namePart, sm.index);
            if (idx >= 0) {
              const startIdx = sm[1] ? Math.max(sm.index, idx - sm[1].length - 2) : idx;
              addBox(sliceBox(seg, startIdx, idx + namePart.length), 'salutation-name', fullTarget);
              harvestNames(namePart, harvested);
            }
          }

          TITLED_NAME_RE.lastIndex = 0;
          let tm;
          while ((tm = TITLED_NAME_RE.exec(txt)) !== null) {
            const namePart = tm[1];
            addBox(sliceBox(seg, tm.index, tm.index + tm[0].length), 'titled-name', tm[0]);
            harvestNames(namePart, harvested);
          }

          // 4) Letterhead / clinic / hospital / street lines in top 22% of page 1 or running footer (bottom 9%)
          const inTopLetterhead = (pi === 0 && seg.y < 0.22);
          const inRunningFooter = (seg.y > 0.91);
          if ((inTopLetterhead || inRunningFooter) && txt.length < 95 && LETTERHEAD_KW_RE.test(txt) && !CLINICAL_HEADING_RE.test(txt) && !isClinicalMeasurement(txt)) {
            if (!/^\s*(?:OBSTETRIC|PELVIC|ABDOMINAL|ANTENATAL|DATING|ANOMALY|GROWTH)?\s*ULTRASOUND\s*(?:SCAN\s*)?REPORT\s*$/i.test(txt)) {
              addBox({ x: seg.x, y: seg.y, w: seg.w, h: seg.h }, 'letterhead', txt);
            }
          }
        }
      }

      pg._rawBoxes = boxes;
    }

    // Pass 2: Cross-document name propagation across ALL pages
    if (!allText && harvested.size > 0) {
      const escaped = [...harvested].map(w => w.replace(/[.*+?^$()|[\]\\]/g, '\\$&'));
      const propRe = new RegExp('\\b(?:' + escaped.join('|') + ')\\b', 'gi');
      for (const pg of pages) {
        const boxes = pg._rawBoxes || [];
        for (const ln of pg.lines) {
          for (const seg of ln.segs) {
            propRe.lastIndex = 0;
            let m;
            while ((m = propRe.exec(seg.text)) !== null) {
              const b = sliceBox(seg, m.index, m.index + m[0].length);
              if (b) boxes.push({ x: b.x, y: b.y, w: b.w, h: b.h, on: true, reason: 'propagated-name', text: m[0], manual: false });
            }
          }
        }
        pg.boxes = mergeBoxes(boxes);
        delete pg._rawBoxes;
      }
    } else if (!allText) {
      for (const pg of pages) {
        pg.boxes = mergeBoxes(pg._rawBoxes || []);
        delete pg._rawBoxes;
      }
    }
    if (window.JRNPro) {
      const cfg = window.JRNPro.getConfig ? window.JRNPro.getConfig() : null;
      const blockTerms = (cfg && cfg.alwaysBlock) || [];
      for (const pg of pages) {
        let touched = false;
        if (blockTerms.length) {
          for (const ln of pg.lines || []) {
            for (const seg of ln.segs || []) {
              const sLow = seg.text.toLowerCase();
              for (const term of blockTerms) {
                const tLow = term.toLowerCase();
                if (tLow.length < 2) continue;
                let idx = sLow.indexOf(tLow);
                while (idx !== -1) {
                  const bx = sliceBox(seg, idx, idx + tLow.length);
                  pg.boxes.push({ x: bx.x, y: bx.y, w: bx.w, h: bx.h, on: true, reason: 'watchlist', text: seg.text.slice(idx, idx + tLow.length), manual: false });
                  touched = true;
                  idx = sLow.indexOf(tLow, idx + tLow.length);
                }
              }
            }
          }
        }
        if (window.JRNPower && typeof window.JRNPower.matchRegexPresets === 'function') {
          const pCfg = window.JRNPower.getConfig ? window.JRNPower.getConfig() : null;
          if (pCfg && pCfg.activeRegexPresets && pCfg.activeRegexPresets.length) {
            for (const ln of pg.lines || []) {
              for (const seg of ln.segs || []) {
                const hits = window.JRNPower.matchRegexPresets(seg.text, pCfg.activeRegexPresets);
                for (const h of hits) {
                  const bx = sliceBox(seg, h.index, h.index + h.length);
                  pg.boxes.push({ x: bx.x, y: bx.y, w: bx.w, h: bx.h, on: true, reason: 'regex-' + h.preset, text: h.text, manual: false });
                  touched = true;
                }
              }
            }
          }
        }
        if (!allText && typeof window.JRNPro.shouldAlwaysPreserve === 'function') {
          for (const b of pg.boxes) {
            if (b.text && b.reason !== 'watchlist' && window.JRNPro.shouldAlwaysPreserve(b.text)) {
              b.on = false;
            }
          }
        }
        if (touched) pg.boxes = mergeBoxes(pg.boxes);
      }
    }
  }

  function markAddressContinuation(lines, startLi, colX, seenSet, addBox) {
    let prevY = lines[startLi].y + lines[startLi].h;
    const lineH = Math.max(0.012, lines[startLi].h);
    for (let k = 1; k <= 4 && startLi + k < lines.length; k++) {
      const ln = lines[startLi + k];
      if (ln.y - prevY > lineH * 1.9) break;
      const seg = ln.segs.find(s => Math.abs(s.x - colX) < 0.08);
      if (!seg) break;
      const t = seg.text.trim();
      if (!t || LABEL_VALUE_RE.test(t) || LABEL_ONLY_RE.test(t) || CLINICAL_HEADING_RE.test(t) || isClinicalMeasurement(t) || t.length > 65) break;
      addBox({ x: seg.x, y: seg.y, w: seg.w, h: seg.h }, 'address-cont', t);
      seenSet.add(startLi + k);
      prevY = ln.y + ln.h;
    }
  }

  function backtrackAddressBlock(lines, startLi, colX, addBox, harvested) {
    let nextY = lines[startLi].y;
    const lineH = Math.max(0.012, lines[startLi].h);
    for (let k = 1; k <= 3 && startLi - k >= 0; k++) {
      const ln = lines[startLi - k];
      if (nextY - (ln.y + ln.h) > lineH * 1.9) break;
      const seg = ln.segs.find(s => Math.abs(s.x - colX) < 0.06);
      if (!seg) break;
      const t = seg.text.trim();
      if (!t || LABEL_VALUE_RE.test(t) || LABEL_ONLY_RE.test(t) || CLINICAL_HEADING_RE.test(t) || isClinicalMeasurement(t) || t.length > 55) break;
      if (/[.?!]\s+[A-Z]/.test(t)) break;
      addBox({ x: seg.x, y: seg.y, w: seg.w, h: seg.h }, 'address-block', t);
      if (/^(?:Mr|Mrs|Ms|Miss|Dr|Prof|Mx)\.?\s+/i.test(t)) harvestNames(t, harvested);
      nextY = ln.y;
    }
  }

  function mergeBoxes(boxes) {
    if (boxes.length <= 1) return boxes;
    const sorted = boxes.slice().sort((a, b) => (a.y - b.y) || (a.x - b.x));
    const out = [];
    for (const b of sorted) {
      let merged = false;
      for (let i = out.length - 1; i >= Math.max(0, out.length - 12); i--) {
        const o = out[i];
        if (o.manual !== b.manual || o.on !== b.on) continue;
        const yOv = Math.min(o.y + o.h, b.y + b.h) - Math.max(o.y, b.y);
        const minH = Math.min(o.h, b.h);
        if (yOv > minH * 0.45) {
          const xGap = Math.max(b.x - (o.x + o.w), o.x - (b.x + b.w));
          if (xGap <= 0.009) {
            const nx0 = Math.min(o.x, b.x), ny0 = Math.min(o.y, b.y);
            const nx1 = Math.max(o.x + o.w, b.x + b.w), ny1 = Math.max(o.y + o.h, b.y + b.h);
            o.x = nx0; o.y = ny0; o.w = nx1 - nx0; o.h = ny1 - ny0;
            merged = true;
            break;
          }
        }
      }
      if (!merged) out.push({ ...b });
    }
    return out;
  }

  // ---------- Layer 2: Scanned / Image-Only PDF Page OCR Fallback ----------
  let ocrWorkerPromise = null;
  async function getOcrWorker() {
    if (!window.Tesseract) throw new Error('Local OCR engine is not available.');
    if (!ocrWorkerPromise) {
      const base = new URL('.', location.href).href;
      ocrWorkerPromise = window.Tesseract.createWorker('eng', 1, {
        workerPath: base + 'vendor/worker.min.js',
        corePath: base + 'vendor/tesseract-core/',
        langPath: base + 'vendor/lang/',
        gzip: true
      }).catch(e => { ocrWorkerPromise = null; throw e; });
    }
    return ocrWorkerPromise;
  }
  async function closeOcrWorker() {
    if (!ocrWorkerPromise) return;
    try { const w = await ocrWorkerPromise; await w.terminate(); } catch {}
    ocrWorkerPromise = null;
  }

  async function ocrPageCanvas(canvas) {
    const worker = await getOcrWorker();
    const res = await worker.recognize(canvas);
    const W = canvas.width, H = canvas.height;
    const words = (res && res.data && res.data.words) || [];
    const items = [];
    for (const w of words) {
      const str = String(w.text || '').trim();
      if (!str || (typeof w.confidence === 'number' && w.confidence < 30)) continue;
      const bb = w.bbox;
      if (!bb) continue;
      const wPx = Math.max(1, bb.x1 - bb.x0), hPx = Math.max(1, bb.y1 - bb.y0);
      items.push({
        str,
        x: clamp01(bb.x0 / W),
        y: clamp01(bb.y0 / H),
        w: clamp01(wPx / W),
        h: clamp01(hPx / H),
        xPx: bb.x0, yPx: bb.y0, wPx, hPx, fontH: hPx
      });
    }
    return items;
  }

  // ---------- Subtle Corner Watermark (matches index.html drawBrandWatermark) ----------
  function drawCornerWatermark(c) {
    try {
      const W = c.width, H = c.height, x = c.getContext('2d');
      if (!x || W < 80 || H < 80) return;
      const m = Math.min(W, H);
      const fs = Math.round(Math.max(11, Math.min(22, m * 0.016)));
      const pad = Math.round(Math.max(12, m * 0.02));
      x.save();
      x.font = "600 " + fs + "px 'Nunito Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
      x.textBaseline = 'alphabetic';
      x.textAlign = 'right';
      x.fillStyle = 'rgba(10, 10, 10, 0.22)';
      x.fillText(BRAND_WM, W - pad, H - pad);
      x.restore();
    } catch {}
  }

  // ---------- Layer 3: Rasterize-and-Rebuild Clean PDF ----------
  function canvasToJpegBytes(canvas, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => {
        if (!blob) { reject(new Error('Failed to encode page image.')); return; }
        blob.arrayBuffer().then(buf => resolve(new Uint8Array(buf)), reject);
      }, 'image/jpeg', quality || 0.90);
    });
  }

  function loadBlobImage(blob) {
    return new Promise((resolve, reject) => {
      const u = URL.createObjectURL(blob);
      const im = new Image();
      im.onload = () => { URL.revokeObjectURL(u); resolve(im); };
      im.onerror = () => { URL.revokeObjectURL(u); reject(new Error('Failed to decode rendered page.')); };
      im.src = u;
    });
  }

  async function buildCleanPdf(session, onProgress) {
    const { PDFDocument } = window.PDFLib;
    const pdfDoc = await PDFDocument.create();

    // Explicitly wipe ALL metadata (GDPR metadata erasure)
    pdfDoc.setTitle('');
    pdfDoc.setAuthor('');
    pdfDoc.setSubject('');
    pdfDoc.setKeywords([]);
    pdfDoc.setProducer('');
    pdfDoc.setCreator('');
    try {
      const infoDict = pdfDoc.getInfoDict && pdfDoc.getInfoDict();
      if (infoDict && infoDict.delete) {
        const PDFName = window.PDFLib.PDFName;
        for (const k of ['Title','Author','Subject','Keywords','Producer','Creator','CreationDate','ModDate']) {
          try { infoDict.delete(PDFName.of(k)); } catch {}
        }
      }
    } catch {}

    let totalRedacted = 0;
    const thumbBlobs = [];
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d', { alpha: false });

    let selectedIndices = session.pages.map((_, idx) => idx).filter(idx => !session.pages[idx].deleted);
    if (session.pageRange && window.JRNPro && typeof window.JRNPro.parsePageRange === 'function') {
      const parsed = window.JRNPro.parsePageRange(session.pageRange, session.pages.length);
      if (parsed.ok) {
        const allow = new Set(parsed.pages);
        const filtered = selectedIndices.filter(idx => allow.has(idx));
        if (filtered.length) selectedIndices = filtered;
      }
    }
    if (!selectedIndices.length) selectedIndices = [0];

    const rotCanvas = document.createElement('canvas');
    const rotCtx = rotCanvas.getContext('2d', { alpha: false });

    for (let si = 0; si < selectedIndices.length; si++) {
      const i = selectedIndices[si];
      const pg = session.pages[i];
      if (onProgress) onProgress('Rebuilding clean PDF… page ' + (si + 1) + ' of ' + selectedIndices.length);
      const im = await loadBlobImage(pg.cleanBlob);
      c.width = pg.widthPx;
      c.height = pg.heightPx;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(im, 0, 0, c.width, c.height);

      const padX = Math.max(4, Math.round(c.width * 0.0042));
      const padY = Math.max(2, Math.round(c.height * 0.0018));
      for (const b of pg.boxes) {
        if (!b.on) continue;
        totalRedacted++;
        const rx = Math.max(0, Math.floor(b.x * c.width) - padX);
        const ry = Math.max(0, Math.floor(b.y * c.height) - padY);
        const rw = Math.min(c.width - rx, Math.ceil(b.w * c.width) + padX * 2);
        const rh = Math.min(c.height - ry, Math.ceil(b.h * c.height) + padY * 2);
        if (window.JRNPro && typeof window.JRNPro.paintRedactionRect === 'function') {
          window.JRNPro.paintRedactionRect(ctx, rx, ry, rw, rh);
        } else {
          ctx.fillStyle = '#000000';
          ctx.fillRect(rx, ry, rw, rh);
        }
      }

      const rot = ((pg.rotation || 0) % 360 + 360) % 360;
      let finalCanvas = c;
      let ptW = pg.origWidthPt, ptH = pg.origHeightPt;
      if (rot !== 0) {
        const swap = rot === 90 || rot === 270;
        rotCanvas.width = swap ? c.height : c.width;
        rotCanvas.height = swap ? c.width : c.height;
        rotCtx.save();
        rotCtx.fillStyle = '#FFFFFF';
        rotCtx.fillRect(0, 0, rotCanvas.width, rotCanvas.height);
        rotCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
        rotCtx.rotate((rot * Math.PI) / 180);
        rotCtx.drawImage(c, -c.width / 2, -c.height / 2);
        rotCtx.restore();
        finalCanvas = rotCanvas;
        if (swap) { ptW = pg.origHeightPt; ptH = pg.origWidthPt; }
      }

      drawCornerWatermark(finalCanvas);
      if (window.JRNPower && typeof window.JRNPower.stampBatesOnCanvas === 'function') {
        const bCtx = finalCanvas.getContext('2d');
        if (bCtx) window.JRNPower.stampBatesOnCanvas(bCtx, finalCanvas.width, finalCanvas.height, si);
      }

      const jpgBytes = await canvasToJpegBytes(finalCanvas, 0.90);
      if (si === 0) {
        thumbBlobs.push(new Blob([jpgBytes], { type: 'image/jpeg' }));
      }

      const embedded = await pdfDoc.embedJpg(jpgBytes);
      const page = pdfDoc.addPage([ptW, ptH]);
      page.drawImage(embedded, {
        x: 0,
        y: 0,
        width: ptW,
        height: ptH
      });
      await new Promise(r => setTimeout(r, 0));
    }
    rotCanvas.width = 0; rotCanvas.height = 0;

    c.width = 0; c.height = 0;

    // Remove Info reference from trailer so pdfinfo sees zero metadata fields
    try {
      if (pdfDoc.context && pdfDoc.context.trailerInfo) {
        delete pdfDoc.context.trailerInfo.Info;
      }
    } catch {}

    const pdfBytes = await pdfDoc.save({ useObjectStreams: false, updateFieldAppearances: false });
    const outName = cleanOutputName(session.origName);
    const file = new File([pdfBytes], outName, { type: 'application/pdf' });
    session.file = file;
    session.redactedCount = totalRedacted;
    session.thumbBlob = thumbBlobs[0] || null;
    return { file, thumbBlob: session.thumbBlob, redactedCount: totalRedacted, pageCount: session.pages.length };
  }

  // ---------- Main Entry Point: Anonymise a PDF File ----------
  async function processPdf(file, opts) {
    const onProgress = (opts && opts.onProgress) || (() => {});
    const allText = !!(opts && opts.allText);

    if (!file || file.size === 0) {
      throw new Error('This PDF file is empty (0 bytes).');
    }
    if (file.size > 150 * 1024 * 1024) {
      throw new Error('This PDF is larger than 150 MB. Split it into smaller parts for on-device processing.');
    }
    onProgress('Loading PDF engine…');
    await ensureLibs();

    const buf = await file.arrayBuffer();
    const u8 = new Uint8Array(buf);
    const head = new TextDecoder('latin1').decode(u8.subarray(0, Math.min(1024, u8.length)));
    if (!head.includes('%PDF-')) {
      throw new Error('This file does not look like a valid PDF or is corrupted.');
    }

    let doc;
    try {
      const loadingTask = window.pdfjsLib.getDocument({
        data: u8,
        disableFontFace: false,
        useSystemFonts: true,
        isEvalSupported: false
      });
      doc = await loadingTask.promise;
    } catch (err) {
      if (err && (err.name === 'PasswordException' || /password/i.test(err.message || ''))) {
        throw new Error('This PDF is password-protected. Unlock or print it to a new PDF first, then try again.');
      }
      throw new Error('Could not open this PDF — it may be corrupted or unsupported.');
    }

    const numPages = doc.numPages || 0;
    if (numPages < 1) {
      try { await doc.destroy(); } catch {}
      throw new Error('This PDF has no pages.');
    }
    if (numPages > MAX_PAGES) {
      try { await doc.destroy(); } catch {}
      throw new Error('This PDF has ' + numPages + ' pages (limit is ' + MAX_PAGES + ' pages for on-device processing). Split it into smaller parts and try again.');
    }

    const pages = [];
    let usedOcr = false;
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d', { alpha: false });

    try {
      for (let p = 1; p <= numPages; p++) {
        onProgress('Reading PDF… page ' + p + ' of ' + numPages);
        const page = await doc.getPage(p);
        const vp1 = page.getViewport({ scale: 1.0 });
        const scale = Math.max(1.0, Math.min(RENDER_SCALE, MAX_EDGE / Math.max(vp1.width, vp1.height)));
        const vp = page.getViewport({ scale });

        c.width = Math.round(vp.width);
        c.height = Math.round(vp.height);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, c.width, c.height);

        await page.render({ canvasContext: ctx, viewport: vp }).promise;

        const tc = await page.getTextContent();
        let items = extractItems(tc, vp);
        const nonWsChars = items.reduce((acc, it) => acc + it.str.replace(/\s+/g, '').length, 0);
        let isScanned = false;

        if (nonWsChars < 15) {
          isScanned = true;
          usedOcr = true;
          onProgress('Scanning image-only page ' + p + ' of ' + numPages + '…');
          items = await ocrPageCanvas(c);
        }

        const cleanBytes = await canvasToJpegBytes(c, 0.94);
        const cleanBlob = new Blob([cleanBytes], { type: 'image/jpeg' });
        const lines = buildLinesAndSegments(items, c.width);

        pages.push({
          pageNum: p,
          origWidthPt: vp1.width,
          origHeightPt: vp1.height,
          widthPx: c.width,
          heightPx: c.height,
          cleanBlob,
          items,
          lines,
          boxes: [],
          isScanned,
          rotation: 0,
          deleted: false
        });

        try { page.cleanup(); } catch {}
        await new Promise(r => setTimeout(r, 0));
      }
    } finally {
      c.width = 0; c.height = 0;
      try { await doc.destroy(); } catch {}
      if (usedOcr) await closeOcrWorker();
    }

    onProgress('Detecting personal details…');
    detectPiiAllPages(pages, { allText });

    const session = {
      origName: file.name || 'document.pdf',
      allText,
      usedOcr,
      pages,
      history: [],
      file: null,
      thumbBlob: null,
      redactedCount: 0
    };

    const built = await buildCleanPdf(session, onProgress);
    return { session, ...built };
  }

  // ---------- Layer 4: Interactive Review & Manual Redaction Modal ----------
  let modalEl = null;
  function ensureModal() {
    if (modalEl) return modalEl;
    const style = document.createElement('style');
    style.textContent = [
      '.jrn-pdf-modal{position:fixed;inset:0;z-index:9999;background:rgba(10,10,10,0.55);display:none;align-items:center;justify-content:center;padding:12px;font-family:"Nunito Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;}',
      '.jrn-pdf-modal.open{display:flex;}',
      '.jrn-pdf-sheet{background:#FAF5EA;color:#0A0A0A;width:min(960px,100%);height:min(92vh,860px);border-radius:18px;border:1px solid rgba(10,10,10,0.12);box-shadow:0 24px 64px rgba(0,0,0,0.28);display:flex;flex-direction:column;overflow:hidden;}',
      '.jrn-pdf-hd{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;border-bottom:1px solid rgba(10,10,10,0.1);background:#FAF5EA;flex-wrap:wrap;}',
      '.jrn-pdf-title{font-weight:800;font-size:15px;letter-spacing:-0.01em;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:42ch;}',
      '.jrn-pdf-sub{font-size:12.5px;color:#65635F;margin:2px 0 0;}',
      '.jrn-pdf-hd-acts{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}',
      '.jrn-pdf-btn{appearance:none;border:1px solid rgba(10,10,10,0.16)!important;background:#fff!important;color:#0A0A0A!important;font:inherit;font-size:13px!important;font-weight:700!important;padding:0 14px!important;height:36px!important;min-height:36px!important;min-width:36px!important;width:auto!important;border-radius:999px!important;cursor:pointer;display:inline-flex!important;align-items:center;justify-content:center;gap:6px;box-shadow:none!important;transition:background .15s,transform .1s;}',
      '.jrn-pdf-btn:hover:not(:disabled){background:#F2ECE0;}',
      '.jrn-pdf-btn:disabled{opacity:0.4;cursor:not-allowed;}',
      '.jrn-pdf-btn.jrn-pdf-pri{background:#01D388!important;border-color:#01D388!important;color:#0A0A0A!important;}',
      '.jrn-pdf-btn.jrn-pdf-pri:hover:not(:disabled){background:#00be7a!important;}',
      '.jrn-pdf-stage{flex:1;overflow:auto;display:flex;align-items:flex-start;justify-content:center;padding:16px;background:#EFE9DC;position:relative;touch-action:none;}',
      '.jrn-pdf-wrap{position:relative;display:inline-block;background:#fff;box-shadow:0 6px 24px rgba(0,0,0,0.14);border-radius:4px;overflow:hidden;user-select:none;-webkit-user-select:none;}',
      '.jrn-pdf-cv{display:block;max-width:100%;height:auto;cursor:crosshair;}',
      '.jrn-pdf-ft{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 16px;border-top:1px solid rgba(10,10,10,0.1);background:#FAF5EA;flex-wrap:wrap;}',
      '.jrn-pdf-nav{display:flex;align-items:center;gap:8px;}',
      '.jrn-pdf-pg{font-size:13px;font-weight:700;min-width:86px;text-align:center;color:#0A0A0A;}',
      '.jrn-pdf-pill{background:#DFF0DF;color:#0A0A0A;font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px;}',
      '.jrn-pdf-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 16px;background:#F3EDE0;border-bottom:1px solid rgba(10,10,10,0.08);}',
      '.jrn-pdf-inp{border:1px solid rgba(10,10,10,0.18);background:#fff;color:#0A0A0A;border-radius:999px;padding:0 12px;height:34px;font:inherit;font-size:13px;min-width:130px;}',
      '.jrn-pdf-del-banner{position:absolute;inset:0;background:rgba(10,10,10,0.62);color:#FAF5EA;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:16px;pointer-events:none;}',
      '@media (max-width:600px){.jrn-pdf-modal{padding:0;}.jrn-pdf-sheet{width:100%;height:100vh;height:100dvh;border-radius:0;border:none;}.jrn-pdf-hd,.jrn-pdf-ft,.jrn-pdf-tools{padding:8px 10px;}.jrn-pdf-stage{padding:10px;}}'
    ].join('');
    document.head.appendChild(style);

    const m = document.createElement('div');
    m.className = 'jrn-pdf-modal';
    m.id = 'jrnPdfModal';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-label', 'Review redacted PDF');
    m.innerHTML =
      '<div class="jrn-pdf-sheet">' +
        '<div class="jrn-pdf-hd">' +
          '<div>' +
            '<p class="jrn-pdf-title" id="jpTitle">Review PDF</p>' +
            '<p class="jrn-pdf-sub">Tap a black box to toggle · drag to add a box</p>' +
          '</div>' +
          '<div class="jrn-pdf-hd-acts">' +
            '<button type="button" class="jrn-pdf-btn" id="jpUndo" disabled>Undo</button>' +
            '<button type="button" class="jrn-pdf-btn" id="jpCancel">Cancel</button>' +
            '<button type="button" class="jrn-pdf-btn jrn-pdf-pri" id="jpDone">Done</button>' +
          '</div>' +
        '</div>' +
        '<div class="jrn-pdf-tools" id="jpTools">' +
          '<input type="text" class="jrn-pdf-inp" id="jpSearchInp" placeholder="Search &amp; redact across all pages…" aria-label="Search term to redact">' +
          '<button type="button" class="jrn-pdf-btn" id="jpSearchBtn">Redact term</button>' +
          '<button type="button" class="jrn-pdf-btn" id="jpRotateBtn" title="Rotate page 90° clockwise">↻ Rotate 90°</button>' +
          '<button type="button" class="jrn-pdf-btn" id="jpDeleteBtn" title="Exclude or restore this page">Delete page</button>' +
          '<input type="text" class="jrn-pdf-inp" id="jpRangeInp" style="max-width:130px;" placeholder="Pages e.g. 1-3" aria-label="Export page range">' +
          '<span id="jpToolMsg" style="font-size:12px;color:#65635F;font-weight:700;"></span>' +
        '</div>' +
        '<div class="jrn-pdf-stage" id="jpStage">' +
          '<div class="jrn-pdf-wrap" id="jpWrap">' +
            '<canvas class="jrn-pdf-cv" id="jpCv"></canvas>' +
          '</div>' +
        '</div>' +
        '<div class="jrn-pdf-ft">' +
          '<div class="jrn-pdf-nav">' +
            '<button type="button" class="jrn-pdf-btn" id="jpPrev" aria-label="Previous page">‹</button>' +
            '<span class="jrn-pdf-pg" id="jpPg">Page 1 of 1</span>' +
            '<button type="button" class="jrn-pdf-btn" id="jpNext" aria-label="Next page">›</button>' +
          '</div>' +
          '<span class="jrn-pdf-pill" id="jpCount">0 redacted</span>' +
        '</div>' +
      '</div>';
    document.body.appendChild(m);
    modalEl = m;
    return m;
  }

  function openReview(session, onApply) {
    const m = ensureModal();
    const cv = m.querySelector('#jpCv');
    const ctx = cv.getContext('2d');
    const titleEl = m.querySelector('#jpTitle');
    const pgEl = m.querySelector('#jpPg');
    const countEl = m.querySelector('#jpCount');
    const prevBtn = m.querySelector('#jpPrev');
    const nextBtn = m.querySelector('#jpNext');
    const undoBtn = m.querySelector('#jpUndo');
    const cancelBtn = m.querySelector('#jpCancel');
    const doneBtn = m.querySelector('#jpDone');
    const searchInp = m.querySelector('#jpSearchInp');
    const searchBtn = m.querySelector('#jpSearchBtn');
    const rotateBtn = m.querySelector('#jpRotateBtn');
    const deleteBtn = m.querySelector('#jpDeleteBtn');
    const rangeInp = m.querySelector('#jpRangeInp');
    const toolMsg = m.querySelector('#jpToolMsg');
    const wrapEl = m.querySelector('#jpWrap');

    const origState = session.pages.map(p => ({ boxes: p.boxes.map(b => ({ ...b })), rotation: p.rotation || 0, deleted: !!p.deleted }));
    const origBoxes = origState.map(st => st.boxes);
    if (rangeInp) rangeInp.value = session.pageRange || '';
    if (toolMsg) toolMsg.textContent = '';
    const history = [];
    let pageIdx = 0;
    let curImg = null;
    let drag = null;

    titleEl.textContent = session.origName;

    function countActive() {
      let n = 0;
      for (const p of session.pages) for (const b of p.boxes) if (b.on) n++;
      return n;
    }

    function updateChrome() {
      const n = session.pages.length;
      pgEl.textContent = 'Page ' + (pageIdx + 1) + ' of ' + n;
      prevBtn.disabled = pageIdx <= 0;
      nextBtn.disabled = pageIdx >= n - 1;
      undoBtn.disabled = history.length === 0;
      const pg = session.pages[pageIdx];
      const act = countActive();
      const rotTag = pg.rotation ? ' · ' + pg.rotation + '°' : '';
      const delTag = pg.deleted ? ' · Excluded' : '';
      countEl.textContent = act + (act === 1 ? ' item redacted' : ' items redacted') + rotTag + delTag;
      if (deleteBtn) deleteBtn.textContent = pg.deleted ? 'Restore page' : 'Delete page';
      let delBanner = wrapEl.querySelector('.jrn-pdf-del-banner');
      if (pg.deleted && !delBanner) {
        delBanner = document.createElement('div');
        delBanner.className = 'jrn-pdf-del-banner';
        delBanner.textContent = 'Page excluded from clean PDF';
        wrapEl.appendChild(delBanner);
      } else if (!pg.deleted && delBanner) {
        delBanner.remove();
      }
    }

    function drawCurrent() {
      if (!curImg) return;
      const pg = session.pages[pageIdx];
      cv.width = pg.widthPx;
      cv.height = pg.heightPx;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(curImg, 0, 0, cv.width, cv.height);

      const padX = Math.max(4, Math.round(cv.width * 0.0042));
      const padY = Math.max(2, Math.round(cv.height * 0.0018));

      for (const b of pg.boxes) {
        const rx = Math.max(0, Math.floor(b.x * cv.width) - padX);
        const ry = Math.max(0, Math.floor(b.y * cv.height) - padY);
        const rw = Math.min(cv.width - rx, Math.ceil(b.w * cv.width) + padX * 2);
        const rh = Math.min(cv.height - ry, Math.ceil(b.h * cv.height) + padY * 2);
        if (b.on) {
          ctx.fillStyle = '#000000';
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeStyle = 'rgba(1, 211, 136, 0.55)';
          ctx.lineWidth = Math.max(1.5, cv.width * 0.0015);
          ctx.strokeRect(rx, ry, rw, rh);
        } else {
          ctx.save();
          ctx.setLineDash([6, 4]);
          ctx.strokeStyle = 'rgba(10, 10, 10, 0.45)';
          ctx.lineWidth = Math.max(1.5, cv.width * 0.0015);
          ctx.strokeRect(rx, ry, rw, rh);
          ctx.restore();
        }
      }

      if (drag && drag.moved) {
        const x0 = Math.min(drag.x0, drag.x1) * cv.width;
        const y0 = Math.min(drag.y0, drag.y1) * cv.height;
        const w = Math.abs(drag.x1 - drag.x0) * cv.width;
        const h = Math.abs(drag.y1 - drag.y0) * cv.height;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
        ctx.fillRect(x0, y0, w, h);
        ctx.strokeStyle = '#01D388';
        ctx.lineWidth = 2;
        ctx.strokeRect(x0, y0, w, h);
      }

      updateChrome();
    }

    async function showPage(idx) {
      pageIdx = idx;
      const pg = session.pages[pageIdx];
      curImg = await loadBlobImage(pg.cleanBlob);
      drawCurrent();
    }

    function ptFromEvent(e) {
      const r = cv.getBoundingClientRect();
      return {
        x: clamp01((e.clientX - r.left) / r.width),
        y: clamp01((e.clientY - r.top) / r.height)
      };
    }

    function onPointerDown(e) {
      if (e.button && e.button !== 0) return;
      e.preventDefault();
      cv.setPointerCapture && cv.setPointerCapture(e.pointerId);
      const p = ptFromEvent(e);
      drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, moved: false };
    }
    function onPointerMove(e) {
      if (!drag) return;
      const p = ptFromEvent(e);
      drag.x1 = p.x; drag.y1 = p.y;
      if (Math.hypot(drag.x1 - drag.x0, drag.y1 - drag.y0) > 0.008) drag.moved = true;
      if (drag.moved) drawCurrent();
    }
    function onPointerUp(e) {
      if (!drag) return;
      const d = drag;
      drag = null;
      const pg = session.pages[pageIdx];
      if (d.moved) {
        const bx = Math.min(d.x0, d.x1), by = Math.min(d.y0, d.y1);
        const bw = Math.abs(d.x1 - d.x0), bh = Math.abs(d.y1 - d.y0);
        if (bw > 0.008 && bh > 0.006) {
          const box = { x: bx, y: by, w: bw, h: bh, on: true, reason: 'manual', text: '', manual: true };
          pg.boxes.push(box);
          history.push({ type: 'add', pageIdx, box });
        }
      } else {
        const pad = 0.005;
        for (let i = pg.boxes.length - 1; i >= 0; i--) {
          const b = pg.boxes[i];
          if (d.x >= b.x - pad && d.x <= b.x + b.w + pad && d.y >= b.y - pad && d.y <= b.y + b.h + pad) {
            b.on = !b.on;
            history.push({ type: 'toggle', pageIdx, box: b });
            break;
          }
        }
      }
      drawCurrent();
    }

    function onModalKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); cancelBtn.click(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && document.activeElement !== searchInp && document.activeElement !== rangeInp) { e.preventDefault(); undoBtn.click(); }
      else if (e.key === 'ArrowLeft' && document.activeElement !== searchInp && document.activeElement !== rangeInp) { prevBtn.click(); }
      else if (e.key === 'ArrowRight' && document.activeElement !== searchInp && document.activeElement !== rangeInp) { nextBtn.click(); }
    }
    window.addEventListener('keydown', onModalKey, true);

    function runSearchRedact() {
      const term = (searchInp.value || '').trim();
      if (term.length < 2) { toolMsg.textContent = 'Enter at least 2 characters.'; return; }
      const tLow = term.toLowerCase();
      const added = [];
      for (let pi = 0; pi < session.pages.length; pi++) {
        const p = session.pages[pi];
        for (const ln of p.lines || []) {
          for (const seg of ln.segs || []) {
            const sLow = seg.text.toLowerCase();
            let idx = sLow.indexOf(tLow);
            while (idx !== -1) {
              const bx = sliceBox(seg, idx, idx + tLow.length);
              const box = { x: bx.x, y: bx.y, w: bx.w, h: bx.h, on: true, reason: 'search', text: seg.text.slice(idx, idx + tLow.length), manual: true };
              p.boxes.push(box);
              added.push({ pageIdx: pi, box });
              idx = sLow.indexOf(tLow, idx + tLow.length);
            }
          }
        }
      }
      if (added.length) {
        history.push({ type: 'batch-add', items: added });
        toolMsg.textContent = 'Redacted ' + added.length + ' match' + (added.length === 1 ? '' : 'es') + '.';
        searchInp.value = '';
        drawCurrent();
      } else {
        toolMsg.textContent = 'No matches for "' + term + '".';
      }
    }
    if (searchBtn) searchBtn.onclick = runSearchRedact;
    if (searchInp) searchInp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); runSearchRedact(); } };
    if (rotateBtn) rotateBtn.onclick = () => {
      const pg = session.pages[pageIdx];
      pg.rotation = ((pg.rotation || 0) + 90) % 360;
      toolMsg.textContent = 'Page rotated to ' + pg.rotation + '°.';
      drawCurrent();
    };
    if (deleteBtn) deleteBtn.onclick = () => {
      const pg = session.pages[pageIdx];
      if (!pg.deleted) {
        const remaining = session.pages.filter(p => !p.deleted).length;
        if (remaining <= 1) { toolMsg.textContent = 'At least 1 page must remain.'; return; }
        pg.deleted = true;
        toolMsg.textContent = 'Page ' + (pageIdx + 1) + ' excluded.';
      } else {
        pg.deleted = false;
        toolMsg.textContent = 'Page ' + (pageIdx + 1) + ' restored.';
      }
      drawCurrent();
    };

    function cleanup() {
      window.removeEventListener('keydown', onModalKey, true);
      cv.removeEventListener('pointerdown', onPointerDown);
      cv.removeEventListener('pointermove', onPointerMove);
      cv.removeEventListener('pointerup', onPointerUp);
      prevBtn.onclick = null; nextBtn.onclick = null;
      undoBtn.onclick = null; cancelBtn.onclick = null; doneBtn.onclick = null;
      if (searchBtn) searchBtn.onclick = null;
      if (rotateBtn) rotateBtn.onclick = null;
      if (deleteBtn) deleteBtn.onclick = null;
      m.classList.remove('open');
    }

    cv.addEventListener('pointerdown', onPointerDown);
    cv.addEventListener('pointermove', onPointerMove);
    cv.addEventListener('pointerup', onPointerUp);

    prevBtn.onclick = () => { if (pageIdx > 0) showPage(pageIdx - 1); };
    nextBtn.onclick = () => { if (pageIdx < session.pages.length - 1) showPage(pageIdx + 1); };
    undoBtn.onclick = () => {
      const h = history.pop();
      if (!h) return;
      const pg = session.pages[h.pageIdx];
      if (h.type === 'batch-add') {
        for (const it of h.items) {
          const p = session.pages[it.pageIdx];
          const idx = p.boxes.indexOf(it.box);
          if (idx >= 0) p.boxes.splice(idx, 1);
        }
        drawCurrent();
        return;
      } else if (h.type === 'add') {
        const idx = pg.boxes.indexOf(h.box);
        if (idx >= 0) pg.boxes.splice(idx, 1);
      } else if (h.type === 'toggle') {
        h.box.on = !h.box.on;
      }
      if (h.pageIdx !== pageIdx) showPage(h.pageIdx);
      else drawCurrent();
    };
    cancelBtn.onclick = () => {
      session.pages.forEach((p, i) => { p.boxes = origBoxes[i]; p.rotation = origState[i].rotation; p.deleted = origState[i].deleted; });
      cleanup();
    };
    doneBtn.onclick = async () => {
      if (rangeInp && rangeInp.value.trim() && window.JRNPro && typeof window.JRNPro.parsePageRange === 'function') {
        const check = window.JRNPro.parsePageRange(rangeInp.value.trim(), session.pages.length);
        if (!check.ok) { toolMsg.textContent = check.error; return; }
        session.pageRange = rangeInp.value.trim();
      } else {
        session.pageRange = '';
      }
      doneBtn.disabled = true;
      doneBtn.textContent = 'Rebuilding…';
      try {
        const rebuilt = await buildCleanPdf(session);
        cleanup();
        if (onApply) onApply(rebuilt);
      } catch (err) {
        console.error(err);
        doneBtn.disabled = false;
        doneBtn.textContent = 'Done';
      }
    };

    doneBtn.disabled = false;
    doneBtn.textContent = 'Done';
    m.classList.add('open');
    showPage(0);
  }

  window.JRNPdf = {
    isPdfFile,
    processPdf,
    buildCleanPdf,
    openReview,
    ensureLibs
  };
})();
