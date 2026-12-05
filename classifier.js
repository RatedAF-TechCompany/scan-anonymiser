/* Scan Anonymiser text classifier (v6). Pure functions, no DOM, no network.
   Loaded by index.html (and usable from a worker or Node for tests).
   Input: OCR words with boxes in source pixels. Output: spans to REDACT (names, dates, times,
   IDs, facility names, personal details) and spans to KEEP (measurements, calipers, anatomy and
   pathology labels, machine settings). It fails safe: unknown text in the header or footer band
   is redacted, and anything that looks like a person or a date is redacted wherever it is. */
'use strict';
(function (root) {
  const W = s => s.split(/\s+/).filter(Boolean);

  // ---------- keep-dictionary: ultrasound, radiology, anatomy, pathology, machine settings ----------
  const KEEP = new Set(W(`
    BPD HC AC FL HL CRL GA EFW AFI MVP NT NB OFD TCD CM CER CI FHR HR BPM GS YS MSD SL TL APAD TAD TTD BIOMETRY BIO
    DIST DISTANCE AREA VOL VOLUME DEPTH LENGTH WIDTH HEIGHT DIAM DIAMETER CIRC PERIM ANGLE THICKNESS THK
    RI PI SD S/D PSV EDV VMAX VMEAN VTI TAMAX TAMEAN TAMV TAP ACC AT PG MAXPG MEANPG ENV TRACE AUTO MANUAL
    MEAS MEASUREMENT MEASUREMENTS CALC CALIPER CALIPERS CALLIPER RESULT RESULTS REPORT WORKSHEET
    AVG MEAN SUM RATIO PCTL PERCENTILE CENTILE ILE SDS ZSCORE Z HADLOCK SHEPARD ROBINSON INTERGROWTH FMF ASUM
    CM MM M ML CC CM2 CM3 MM2 MM3 MMHG KPA CM/S M/S MM/S HZ KHZ MHZ DB MS SEC S G KG GR LB OZ W D WK WKS WEEK WEEKS DAY DAYS
    GN GAIN DR DYN FR FPS MI TI TIS TIB TIC PRF WF WALL FILTER FREQ FRQ PWR POWER MAP CF CFM PW CW PD PDI DOPPLER COLOR COLOUR
    HARM HARMONIC THI CHI SRI XBEAM SONOCT COMPOUND ZOOM FOCUS FOC PROBE B M 2D 3D 4D 5D HD HDLIVE CINE FRZ FREEZE LIVE
    SCALE BASELINE STEER SV SVOL GATE ANG FLOW VEL VELOCITY SPEED PERSIST DENS PRESET EXAM APP
    OB GYN OB/GYN OBGYN OBS OBST OBSTETRIC OBSTETRICS GYNAE GYNAECOLOGY GYNECOLOGY EARLY FIRST SECOND THIRD TRIMESTER
    ABD ABDO ABDOMEN ABDOMINAL VASC VASCULAR CARD CARDIAC ECHO SMALL PARTS MSK PELVIS PELVIC TV TVS TA TAS TAUS TVUS EV
    US USS ULTRASOUND SONO DUPLEX ELASTO ELASTOGRAPHY SWE STRAIN CONTRAST BREAST THYROID NECK RENAL UROLOGY UROLOG
    LIVER HEPATIC KIDNEY KIDNEYS SPLEEN SPLENIC PANCREAS PANCREATIC GALLBLADDER GB CBD CHD IVC AORTA AORTIC PORTAL PV HV
    VEIN VEINS ARTERY ARTERIES ARTERIAL VENOUS BLADDER UB URINARY PROSTATE PROSTATIC URETER URETHRA
    UTERUS UTERINE UT ENDOMETRIUM ENDOMETRIAL ENDO ET MYOMETRIUM OVARY OVARIES OVARIAN OV ADNEXA ADNEXAL CERVIX CERVICAL CX
    POUCH DOUGLAS POD FUNDUS FUNDAL CAVITY TUBE TUBAL FOLLICLE FOLLICLES DOMINANT
    FETUS FETAL FETALHR FOETUS FOETAL PLACENTA PLACENTAL PLAC CORD UMBILICAL UA MCA DV AMNIOTIC FLUID LIQUOR YOLK SAC
    GESTATIONAL EMBRYO EMBRYONIC HEART CARDIAC POLE HEAD ABDOMEN FEMUR HUMERUS RADIUS ULNA TIBIA FIBULA SPINE SPINAL
    BRAIN CEREBELLUM CEREBRAL CISTERNA MAGNA VENTRICLE VENTRICLES VENTRICULAR NUCHAL NASAL BONE FACE FACIAL LIPS LIP PALATE
    ORBIT ORBITS STOMACH BOWEL KIDNEY HANDS HAND FEET FOOT LIMB LIMBS PRESENTATION CEPHALIC BREECH TRANSVERSE LIE
    ISTHMUS LOBE NODE NODES LYMPH AXILLA AXILLARY TESTIS TESTES TESTICLE TESTICULAR SCROTUM SCROTAL EPIDIDYMIS
    MUSCLE TENDON LIGAMENT JOINT SHOULDER KNEE HIP WRIST ELBOW ANKLE ACHILLES ROTATOR CUFF
    CAROTID CCA ICA ECA VERT VERTEBRAL JUGULAR IJV SFA CFA PFA POP POPLITEAL FEMORAL SUBCLAVIAN BRACHIAL RADIAL
    APPENDIX COLON LUNG LUNGS PLEURAL DIAPHRAGM PERICARDIAL PERICARDIUM MITRAL TRICUSPID PULMONARY VALVE
    LV RV LA RA LVOT RVOT SEPTUM IVS LVPW LVIDD LVIDS EF FS TAPSE
    CYST CYSTS CYSTIC FIBROID FIBROIDS MYOMA MYOMAS LEIOMYOMA ADENOMYOSIS POLYP POLYPS MASS MASSES LESION LESIONS
    NODULE NODULES TUMOUR TUMOR STONE STONES CALCULUS CALCULI GALLSTONE GALLSTONES SLUDGE HYDRONEPHROSIS HYDRO
    HEMATOMA HAEMATOMA ABSCESS COLLECTION ECTOPIC MOLAR ANEURYSM THROMBUS CLOT PLAQUE STENOSIS OCCLUSION REFLUX
    FREE ECHOGENIC HYPOECHOIC HYPERECHOIC ANECHOIC ISOECHOIC HETEROGENEOUS HOMOGENEOUS SOLID COMPLEX SIMPLE SEPTATED
    SEPTUM SEPTATION DERMOID ENDOMETRIOMA HEMORRHAGIC HAEMORRHAGIC CORPUS LUTEUM LUTEAL PCOS POLYCYSTIC HERNIA FATTY
    CIRRHOSIS METASTASIS METS LIPOMA CALCIFICATION CALCIFIED MICROCALCIFICATION DILATED DILATATION THICKENED
    EFFUSION ASCITES OEDEMA EDEMA HYDROPS PREVIA PRAEVIA LOW LYING ANTERIOR POSTERIOR FUNDAL LATERAL MEDIAL
    VIABLE NONVIABLE SINGLETON TWIN TWINS TRIPLETS GESTATION PREGNANCY IUP IUGR SGA LGA FGR MISCARRIAGE
    LT RT L R LEFT RIGHT BILAT BILATERAL SAG SAGITTAL TRANS TRV TRANSV LONG LONGITUDINAL AXIAL CORONAL OBLIQUE AP PA
    MID UPPER LOWER POLE ANT POST SUP INF MED LAT PROX DISTAL PROXIMAL VIEW PLANE SECTION
    NO NOT SEEN NORMAL ABNORMAL SIZE LARGE SINGLE MULTIPLE AND OF WITH IN ON TO OR THE A AN IS NIL
    VISUALISED VISUALIZED IMPRESSION FINDINGS NOTE ARROW TOTAL CURRENT PREV PREVIOUS
  `.toUpperCase()));
  const PROBE = /^[A-Z]{0,4}\d{1,2}(?:-\d{1,2})?[A-Z]{0,3}(?:-[A-Z0-9]{1,3})?$/;          // C5-1, L12-3, IC5-9-D, 4C, RAB6-D
  const FACILITY = W('HOSPITAL HOSP POLYCLINIC CLINIC CLINICS MEDICAL MEDICALS MEDICINE CENTRE CENTER CENTRES CENTERS HEALTH HEALTHCARE INFIRMARY SURGERY IMAGING DIAGNOSTIC DIAGNOSTICS MATERNITY LABS LABORATORY INSTITUTE UNIVERSITY TRUST NHS SPECIALIST SPECIALISTS SERVICES LTD LIMITED INC LLC PLC FOUNDATION FERTILITY HOSPITALS POLYCLINICS TEACHING REGIONAL DISTRICT MUNICIPAL GENERAL ROYAL MISSION CATHOLIC METHODIST PRESBYTERIAN ADVENTIST MEMORIAL WOMENS CHILDRENS WELLNESS SCANS SCANNING RADIOLOGY DEPT DEPARTMENT');
  const FAC_STRONG = new Set(W('HOSPITAL HOSP POLYCLINIC CLINIC CLINICS MEDICAL INFIRMARY SURGERY IMAGING DIAGNOSTIC DIAGNOSTICS MATERNITY INSTITUTE UNIVERSITY TRUST NHS SPECIALIST LTD LIMITED INC LLC PLC FOUNDATION FERTILITY HOSPITALS POLYCLINICS HEALTHCARE WELLNESS CENTRE CENTER CENTRES CENTERS LABORATORY'));
  const FAC_ALL = new Set(FACILITY);
  const NAME_LBL = /^(NAME|NAMES|PATIENT|PATIENTS|PT|PAT|PTNAME|DR|DR\.|DOCTOR|REF|REF\.|REFERRER|REFERRING|REFDR|PHYSICIAN|PHYS|OPERATOR|OPER|OP|SONOGRAPHER|SONOG|SONO|TECH|TECHNICIAN|PERFORMED|PERF|BY|MR|MRS|MS|MISS|MASTER|PROF|NURSE|MIDWIFE|SURNAME|FIRSTNAME|FORENAME|GIVEN|LAST|USER|READER|REPORTER|EXAMINER|INITIALS)$/;
  const ID_LBL = /^(ID|IDS|PID|MRN|MR#|MRN#|UR|URN|NHS|CHI|HOSPNO|HOSP|NO|NO\.|NUM|NUMBER|ACC|ACC#|ACC\.|ACCESSION|ACCNO|EXAM#|STUDY|STUDYID|SERIES|VISIT|ENCOUNTER|CASE|FILE|FOLIO|REG|REGNO|CARD|INS|POLICY|PHONE|TEL|MOB|MOBILE|ADDR|ADDRESS|EMAIL|NIN|SSN|PASSPORT|#)$/;
  const PERS_LBL = /^(AGE|SEX|GENDER|DOB|D\.O\.B|D\.O\.B\.|BIRTH|BIRTHDATE|BORN|WEIGHT|HEIGHT|BMI|PARA|GRAVIDA|G\dP\d)$/;
  const DATE_LBL = /^(DATE|DATED|LMP|EDD|EDC|DOB|D\.O\.B|D\.O\.B\.|EXAM|EXAMDATE|STUDYDATE|SCAN|SCANDATE|TIME|ON|DOE|DUE|BIRTH|DOS|VISIT)$/;
  const MONTHS = 'JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUNE?|JULY?|AUG(?:UST)?|SEP(?:T(?:EMBER)?)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?';
  const DATE_RE = [
    /\b\d{1,2}\s?[\/.\-]\s?\d{1,2}\s?[\/.\-]\s?\d{2,4}\b/g,                         // 12/03/2026, 03.12.26, 12-3-26
    /\b(?:19|20)\d{2}\s?[\/.\-]\s?\d{1,2}\s?[\/.\-]\s?\d{1,2}\b/g,                   // 2026-03-12
    new RegExp(`\\b\\d{1,2}(?:ST|ND|RD|TH)?[\\s\\-\\/.,]*(?:${MONTHS})[\\s\\-\\/.,]*(?:\\d{4}|\\d{2})\\b`, 'gi'), // 12-Mar-2026, 12 MAR 26
    new RegExp(`\\b(?:${MONTHS})[\\s\\-\\/.,]*\\d{1,2}(?:ST|ND|RD|TH)?,?[\\s\\-\\/.,]*(?:\\d{4}|\\d{2})\\b`, 'gi'), // Mar 12, 2026
    new RegExp(`\\b(?:${MONTHS})[\\s\\-\\/.,]+(?:19|20)\\d{2}\\b`, 'gi'),            // MAR 2026
    /\b(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\b/g,                   // 20260312 (DICOM DA)
    /\b(?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])(?:19|20)\d{2}\b/g,                   // 12032026
  ];
  const TIME_RE = [/\b\d{1,2}\s?[:h]\s?\d{2}(?:\s?[:]\s?\d{2})?(?:\s?[AP]\.?M\.?)?\b/gi, /\b\d{1,2}\s?[AP]\.?M\b/gi];
  const UNIT = '(?:CM\\/S|M\\/S|MM\\/S|CM2|CM3|MM2|MM3|CM²|CM³|MM²|MMHG|KPA|BPM|MHZ|KHZ|HZ|DB|ML|CC|CM|MM|MS|SEC|KG|GR|G|LB|OZ|%|S|M|W|D)';
  const NUM = '\\d+(?:[.,]\\d+)?';
  const MEAS_TOKEN = [
    new RegExp(`^[<>~±+]?${NUM}${UNIT}$`, 'i'),                       // 2.34cm, 145bpm, 12%
    /^\d{1,2}\s?W\s?\+?\s?\d\s?D?$/i, /^\d{1,2}W$/i, /^\d{1,2}D$/i,     // 12w3d, 12w+3d, 12w
    /^\(?[±+]\s?\d{1,2}[WD](?:\d[D])?\)?$/i,                           // (±1w2d)
    /^[<>~±]?\d{1,3}[.,]\d{1,3}$/,                                       // plain decimals: 1.23, 0,65
    /^(?:D|L|W|H|M|A|V|C|P|DIST|AREA|VOL)[1-9]$/i,                       // D1 L2 W3 M1
    /^\d{1,2}[/:]\d{1,2}$/,                                              // 1/3 slice counters, ratios like 3:1 (dates need a year)
    /^[+x×.·:|\-=_*#\/\\()[\]<>]+$/i,                                    // caliper and cursor glyphs
    /^(?:\d+|\d+[.,]\d+)?(?:CM|MM|ML)\^?[23]$/i,
  ];
  const UNIT_ONLY = new RegExp(`^${UNIT}$`, 'i');

  const clean = t => String(t || '').toUpperCase().replace(/[“”"'`’]/g, '').replace(/^[,;:.\[\](){}]+|[,;:\[\](){}]+$/g, '');
  const bare = t => clean(t).replace(/[.:]+$/, '');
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
  const KEEP_LONG = [...KEEP].filter(k => k.length >= 5);
  const OCR_FIX = s => s.replace(/0/g, 'O').replace(/1/g, 'I').replace(/5/g, 'S').replace(/8/g, 'B').replace(/\|/g, 'I');
  function inKeep(tok) {
    const b = bare(tok); if (!b) return false;
    if (KEEP.has(b) || KEEP.has(b.replace(/[.\-]/g, ''))) return true;
    if (/[A-Z]/.test(b) && /^[A-Z0-9|]+$/.test(b) && /[A-Z]{3}/.test(b)) { const f = OCR_FIX(b); if (KEEP.has(f)) return true; }
    if (b.length >= 5 && /^[A-Z0-9|]+$/.test(b)) { const f = OCR_FIX(b), m = b.length >= 8 ? 2 : 1; return KEEP_LONG.some(k => lev(f, k, m) <= m); }
    return false;
  }
  function isFacility(tok) {
    const b = bare(tok).replace(/['’]S$/, 'S').replace(/[^A-Z0-9]/g, ''); if (b.length < 3) return 0;
    if (FAC_STRONG.has(b)) return 2; if (FAC_ALL.has(b)) return 1;
    if (b.length >= 6) { const f = OCR_FIX(b); for (const k of FAC_STRONG) if (k.length >= 6 && lev(f, k, 1) <= 1) return 2; }
    return 0;
  }
  const isMeasCore = b => MEAS_TOKEN.some(r => r.test(b));
  const isMeasTok = t => {               // also readouts OCR glued together: 'GA-12w3d', 'D1:2.34cm', 'BPD=2.45cm'
    const b = clean(t).replace(/¢/g, 'C'); if (isMeasCore(b)) return true;     // v7: OCR reads 'cm' as '¢m'
    return [/^([A-Z]{1,5}|[A-Z]\/[A-Z])[-:=]?(\d.*)$/, /^([A-Z]{1,4}\d)[-:=.]?(\d.*)$/].some(re => {   // v7: 'D1.2.34cm' (space read as a dot)
      const m = b.match(re); return !!(m && (KEEP.has(m[1]) || /^[DLWHMAV]\d$/.test(m[1])) && isMeasCore(m[2]));
    });
  };
  const isAlpha = t => /^[A-Za-z][A-Za-z'’\-.]*[A-Za-z.]?$/.test(String(t).replace(/[,;:]$/, ''));
  const isCapWord = t => { const s = String(t).replace(/[,;:.]+$/, ''); return /^[A-Z][A-Za-z'’\-]{1,}$/.test(s); };
  const isInitial = t => /^[A-Z]\.?$/.test(String(t).replace(/,$/, ''));
  const digits = t => (String(t).match(/\d/g) || []).length;

  // ---------- grouping OCR words into phrases (same line, small gaps) ----------
  function groupLines(words) {
    const ws = words.filter(w => w && w.w > 0 && w.h > 0 && String(w.text || '').trim()).map(w => ({...w, text: String(w.text).trim()}));
    ws.sort((a, b) => (a.y + a.h / 2) - (b.y + b.h / 2) || a.x - b.x);
    const lines = [];
    for (const w of ws) {
      const cy = w.y + w.h / 2;
      let best = null;
      for (const L of lines) {
        const last = L.words[L.words.length - 1], lh = Math.max(L.h, w.h);
        if (Math.abs((L.y + L.h / 2) - cy) > lh * 0.55) continue;
        const gap = w.x - (last.x + last.w);
        if (gap > lh * 1.6 || gap < -lh * 0.8) continue;
        best = L; break;
      }
      if (best) { best.words.push(w); best.words.sort((a, b) => a.x - b.x); const x0 = Math.min(best.x, w.x), y0 = Math.min(best.y, w.y); best.w = Math.max(best.x + best.w, w.x + w.w) - x0; best.h = Math.max(best.y + best.h, w.y + w.h) - y0; best.x = x0; best.y = y0; }
      else lines.push({x: w.x, y: w.y, w: w.w, h: w.h, words: [w]});
    }
    return lines;
  }

  // ---------- tagging one phrase ----------
  const REDACT = new Set(['NAME', 'DATE', 'TIME', 'ID', 'FACILITY', 'PERSONAL', 'TEXT']);
  function tagLine(line, zone) {
    const toks = line.words.map(w => ({w, t: w.text, u: clean(w.text), tag: null, strong: false, why: ''}));
    const n = toks.length;
    // joined string with token offsets, for patterns that cross word boundaries (12 MAR 26)
    let s = '', offs = [];
    toks.forEach((k, i) => { if (i) s += ' '; offs.push([s.length, s.length + k.t.length]); s += k.t; });
    const markRange = (a, b, tag) => { offs.forEach(([x0, x1], i) => { if (x1 > a && x0 < b && !toks[i].strong) { toks[i].tag = tag; toks[i].strong = true; toks[i].why = 'pattern'; } }); };
    for (const r of DATE_RE) { r.lastIndex = 0; let m; while ((m = r.exec(s))) markRange(m.index, m.index + m[0].length, 'DATE'); }
    for (const r of TIME_RE) { r.lastIndex = 0; let m; while ((m = r.exec(s))) markRange(m.index, m.index + m[0].length, 'TIME'); }
    // per-token patterns
    for (let i = 0; i < n; i++) {
      const k = toks[i], u = k.u, b = bare(k.t);
      if (k.strong) continue;
      if (/\^/.test(k.t) && /[A-Za-z]{2}/.test(k.t)) { k.tag = 'NAME'; k.strong = true; k.why = 'dicom-name'; continue; }   // MENSAH^AKOSUA
      if (/@/.test(k.t) || /^\+?\d[\d\s\-]{8,}$/.test(k.t)) { k.tag = 'ID'; k.strong = true; k.why = 'contact'; continue; }
      if (!isMeasTok(k.t) && (digits(u) >= 6 || (digits(u) >= 4 && /[A-Z]/.test(u) && /\d[A-Z]|[A-Z]\d/.test(u) && !PROBE.test(u)) || /^\d{2,}[\/\-]\d{2,}([\/\-]\d+)*$/.test(u) || (/^[A-Z]{2,5}[\/\-]\d{2,}/.test(u) && digits(u) >= 4))) { k.tag = 'ID'; k.strong = true; k.why = 'long-number'; continue; }
      if (isMeasTok(k.t) || UNIT_ONLY.test(u)) { k.tag = 'MEAS'; continue; }
      if (inKeep(k.t) || PROBE.test(b)) { k.tag = 'LABEL'; continue; }
      const f = isFacility(k.t); if (f) { k.tag = f === 2 ? 'FACILITY' : 'FAC?'; k.strong = f === 2; k.why = 'facility'; continue; }
    }
    // measurement label + value pairs: a short token or keep word right before a number is part of a readout (D1 2.34 cm, Gn 54)
    for (let i = 0; i < n; i++) {
      const k = toks[i]; if (k.tag) continue;
      const nx = toks[i + 1], pv = toks[i - 1];
      if (/^\d{1,4}$/.test(k.u) && pv && (pv.tag === 'LABEL' || pv.tag === 'MEAS')) { k.tag = 'MEAS'; continue; }
      if (/^\d{1,4}$/.test(k.u) && nx && (nx.tag === 'MEAS' && UNIT_ONLY.test(nx.u))) { k.tag = 'MEAS'; continue; }
      if (k.u.length <= 3 && /^[A-Z0-9]+$/.test(k.u) && nx && nx.tag === 'MEAS' && !REDACT.has(nx.tag) && zone !== 'band') { k.tag = 'MEAS'; k.why = 'meas-label'; continue; }
    }
    // label-driven tags: NAME:, ID:, DOB:, Age: ... the label and what follows it on the phrase
    const isLbl = (u, re) => re.test(u.replace(/[:.=]+$/, '').replace(/^#/, '')) || re.test(u.replace(/:$/, ''));
    for (let i = 0; i < n; i++) {
      const k = toks[i], u = k.u;
      if (k.strong && k.tag !== 'FACILITY') continue;
      const lu = u.replace(/[:=]+$/, '');
      let tag = null;
      if (isLbl(lu, NAME_LBL) && !(lu === 'BY' && i === 0) && !(lu === 'NO')) tag = 'NAME';
      else if (isLbl(lu, PERS_LBL)) tag = 'PERSONAL';
      else if (isLbl(lu, ID_LBL) && (lu !== 'NO' || (toks[i-1] && /^(HOSP|PT|PATIENT|ACC|EXAM|STUDY|REG|FILE|CARD|FOLIO|UR|CASE)\.?$/.test(toks[i-1].u)) || (toks[i+1] && /\d/.test(toks[i+1].u)))) tag = 'ID';
      if (!tag) continue;
      // the value must be there: something after the label (or the label ends with ':' / '=')
      const hasVal = i + 1 < n;
      if (tag === 'NAME' && hasVal && !/[A-Za-z]{2}/.test(toks[i + 1].t) && !/^[A-Z]\.?$/.test(toks[i + 1].t)) continue;   // 'DR 66' is dynamic range, not a doctor
      if (!hasVal && !/[:=]$/.test(u) && tag !== 'NAME') continue;
      if (!hasVal && tag === 'NAME' && !/[:=]$/.test(u) && !/^(DR|DR\.|MR|MRS|MS|MISS|PROF)$/.test(lu)) continue;
      k.tag = tag; k.strong = true; k.why = 'label';
      // take following tokens until another label or a measurement readout
      for (let j = i + 1; j < n; j++) {
        const q = toks[j], qu = q.u.replace(/[:=]+$/, '');
        if (q.strong && q.tag !== tag) break;
        if (j > i + 1 && (isLbl(qu, NAME_LBL) && qu !== 'BY' || isLbl(qu, ID_LBL) && qu !== 'NO' || isLbl(qu, PERS_LBL) || isLbl(qu, DATE_LBL))) break;
        if (q.tag === 'MEAS' && /[A-Z]/.test(q.u) && /\d/.test(q.u) && tag !== 'PERSONAL') break;     // 'D1 2.3cm' after a name stays
        if (tag === 'NAME' && j > i + 4) break;
        if ((tag === 'ID' || tag === 'PERSONAL') && j > i + 2) break;
        q.tag = tag; q.strong = true; q.why = 'after-label';
      }
    }
    // date labels right before a date (LMP 01/01/2026, EDD 18/03/2027, DOB 19900514)
    for (let i = 0; i + 1 < n; i++) { const k = toks[i], nx = toks[i + 1]; if (isLbl(k.u.replace(/[:=]+$/, ''), DATE_LBL) && nx.tag === 'DATE') { k.tag = 'DATE'; k.strong = true; k.why = 'date-label'; } }
    // facility: the facility word plus its neighbouring words that aren't measurements (TEMA POLYCLINIC, Ridge Hospital Accra)
    for (let i = 0; i < n; i++) {
      const k = toks[i]; if (k.tag !== 'FACILITY' && !(k.tag === 'FAC?' && toks.some(o => o.tag === 'FACILITY'))) continue;
      k.tag = 'FACILITY'; k.strong = true;
      for (const dir of [-1, 1]) for (let j = i + dir; j >= 0 && j < n; j += dir) {
        const q = toks[j]; if (q.tag === 'MEAS' || (q.strong && q.tag !== 'FACILITY')) break;
        if (!/[A-Za-z]/.test(q.t) && !/^[&,\-.]+$/.test(q.t)) break;
        q.tag = 'FACILITY'; q.strong = true; q.why = 'facility-phrase';
      }
    }
    toks.forEach(k => { if (k.tag === 'FAC?') k.tag = null; });
    // person patterns without a label: 'KWAME A.', 'A. Mensah', 'MENSAH, AKOSUA', two or more unknown capitalised words
    for (let i = 0; i < n; i++) {
      const k = toks[i], nx = toks[i + 1]; if (!nx) continue;
      if (k.tag || nx.tag && !(nx.tag === 'LABEL' && isInitial(nx.t))) continue;
      const a = k.t, b = nx.t;
      const pair = (isCapWord(a) && isInitial(b) && /^[A-Z][a-zA-Z]{2,}/.test(a)) || (isInitial(a) && isCapWord(b) && b.replace(/[,.]$/, '').length >= 3) ||
                   (/,$/.test(a) && isCapWord(a) && isCapWord(b)) ;
      if (pair && !inKeep(a.replace(/[,.]$/, '')) ) { k.tag = nx.tag = 'NAME'; k.strong = nx.strong = true; k.why = nx.why = 'person-pattern'; }
    }
    for (let i = 0; i < n; ) {
      let j = i; while (j < n && !toks[j].tag && isAlpha(toks[j].t) && /^[A-Z]/.test(toks[j].t) && bare(toks[j].t).length >= 2) j++;
      if (j - i >= 2) for (let q = i; q < j; q++) { toks[q].tag = 'NAME'; toks[q].strong = true; toks[q].why = 'capitalised-run'; }
      i = Math.max(j, i + 1);
    }
    // zone defaults for anything still unknown
    for (const k of toks) {
      if (k.tag) continue;
      if (zone === 'band') { k.tag = 'TEXT'; k.strong = true; k.why = 'header-band'; continue; }
      if (/^\d{1,4}$/.test(k.u)) { k.tag = 'MEAS'; k.why = 'scale-number'; continue; }        // depth / scale ticks
      if (bare(k.t).length <= 1) { k.tag = 'MEAS'; k.why = 'glyph'; continue; }
      const bt = bare(k.t);
      if (bt.length >= 3 && bt.length <= 4 && /^[A-Z]+$/.test(bt) && KEEP_LONG.some(w => w.includes(bt))) { k.tag = 'LABEL'; k.why = 'label-fragment'; continue; }   // 'NEY' from a half-read 'KIDNEY'
      if (isAlpha(k.t) && bt.length >= 3 && /^[A-Z]/.test(k.t)) { k.tag = 'TEXT'; k.strong = false; k.why = 'unknown-word'; continue; }   // fail safe, but overridable
      k.tag = 'MEAS'; k.why = 'short-token';
    }
    // a glyph sitting between two redacted tokens is redacted too, so the box is continuous
    for (let i = 1; i + 1 < n; i++) if (!REDACT.has(toks[i].tag) && REDACT.has(toks[i-1].tag) && REDACT.has(toks[i+1].tag) && toks[i].u.length <= 2) { toks[i].tag = toks[i-1].tag; toks[i].strong = toks[i-1].strong; }
    return toks;
  }

  // ---------- spans: contiguous tokens with the same decision become one box ----------
  const PRIORITY = ['NAME', 'ID', 'DATE', 'PERSONAL', 'FACILITY', 'TIME', 'TEXT'];
  function spansOf(line, toks, zone) {
    const out = []; let cur = null;
    for (const k of toks) {
      const redact = REDACT.has(k.tag);
      if (cur && cur.redact === redact) { cur.toks.push(k); continue; }
      cur = {redact, toks: [k]}; out.push(cur);
    }
    return out.map(sp => {
      const ws = sp.toks.map(k => k.w), x0 = Math.min(...ws.map(w => w.x)), y0 = Math.min(...ws.map(w => w.y));
      const x1 = Math.max(...ws.map(w => w.x + w.w)), y1 = Math.max(...ws.map(w => w.y + w.h));
      const tags = sp.toks.map(k => k.tag);
      const cls = sp.redact ? (PRIORITY.find(p => tags.includes(p)) || 'TEXT') : (tags.includes('LABEL') && !tags.some(t => t === 'MEAS' && /\d/.test(sp.toks[tags.indexOf(t)].u)) ? 'LABEL' : 'MEAS');
      return {x: x0, y: y0, w: x1 - x0, h: y1 - y0, text: sp.toks.map(k => k.t).join(' '), redact: sp.redact, strong: sp.redact ? sp.toks.some(k => k.strong) : false,
              cls, zone, conf: Math.round(Math.min(...ws.map(w => w.conf == null ? 100 : w.conf))), tags, whys: sp.toks.map(k => k.why), ws};
    });
  }

  // ctx: {W, H, inCone(rect) -> bool, band: fraction of the height treated as header (default .16), foot: footer fraction (.06)}
  function zoneOf(r, ctx) {
    const cy = (r.y + r.h / 2) / ctx.H, band = ctx.band == null ? 0.16 : ctx.band, foot = ctx.foot == null ? 0.06 : ctx.foot;
    if (cy < band || cy > 1 - foot) return 'band';
    if (ctx.inCone && ctx.inCone(r)) return 'sector';
    return 'side';
  }
  function classify(words, ctx) {
    const spans = [];
    for (const line of groupLines(words)) {
      const zone = zoneOf(line, ctx);
      spans.push(...spansOf(line, tagLine(line, zone), zone));
    }
    return spans;
  }
  // quick string-level helper for tests: classify('Name: MENSAH, AKOSUA', 'band') -> [{text, redact, cls}]
  function classifyText(text, zone) {
    let x = 0; const words = String(text).split(/\s+/).filter(Boolean).map(t => { const w = {text: t, x, y: 0, w: t.length * 10, h: 14, conf: 95}; x += t.length * 10 + 6; return w; });
    const line = {x: 0, y: 0, w: x, h: 14, words};
    return spansOf(line, tagLine(line, zone || 'sector'), zone || 'sector').map(s => ({text: s.text, redact: s.redact, cls: s.cls, strong: s.strong}));
  }
  root.ScanClassifier = {classify, classifyText, groupLines, zoneOf, inKeep, isFacility, KEEP};
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
if (typeof module !== 'undefined' && module.exports) module.exports = (typeof self !== 'undefined' ? self : globalThis).ScanClassifier;
