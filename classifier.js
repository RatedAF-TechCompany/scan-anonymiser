/* Scan Anonymiser text classifier (v10: identifiers only). Pure functions, no DOM, no network.
   Loaded by index.html (and usable from a worker or Node for tests).
   Input: OCR words with boxes in source pixels. Output: spans to REDACT and spans to KEEP.
   REDACT = only things that identify the patient or the visit: names (patient, referrer, operator), dates of birth, scan dates
   and times, patient / accession / NHS / MRN numbers and other codes, phone / email, and the clinic or hospital name.
   KEEP = everything else: caliper measurements, numbers with units, gestational age, machine settings (MI, TIS, Gn, Frq ...),
   probe codes, manufacturer and model names, exam presets, and anatomy / orientation / pathology labels.
   v10 removed the old "unknown text in the header band is redacted" fallback: numbers, units, glyphs and dictionary words are
   never covered just because of where they sit. Only a word that looks like a person's name (or an identifier pattern) is. */
'use strict';
(function (root) {
  const W = s => s.split(/\s+/).filter(Boolean);

  // ---------- keep-dictionary: ultrasound, radiology, anatomy, pathology, machine settings ----------
  // ---------- keep-dictionary: ultrasound, radiology, anatomy, pathology, machine settings ----------
  const KEEP = new Set(W(`
    BPD HC AC FL HL CRL GA EFW AFI MVP NT NB OFD TCD CM CER CI FHR HR BPM GS YS MSD SL TL APAD TAD TTD BIOMETRY BIO
    DIST DISTANCE AREA VOL VOLUME DEPTH LENGTH WIDTH HEIGHT DIAM DIAMETER CIRC PERIM ANGLE THICKNESS THK
    RI PI SD S/D PSV EDV VMAX VMEAN VTI TAMAX TAMEAN TAMV TAP AT PG MAXPG MEANPG ENV TRACE AUTO MANUAL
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
  // v10: a much wider dictionary of things that are never a patient identifier: machine settings, exam presets, probe
  // and manufacturer words, anatomy, orientation, pathology and report vocabulary.
  const KEEP_MORE = W(`
    MTURBO BMODE MMODE IVSD XPORTE DVT CFV SFV DFV PFV PTV ATV TURBO XPORT LMP EDD EDC AO DYN PERSIST PRC PRS PST SRI CRI WF SV STEER MODE SETTING SETTINGS PRESETS GEN GENERAL STD STANDARD PEN PENETRATION RES RESOLUTION
    TRIM CHROMA TINT REJECT REJ EDGE ENH ENHANCE SMOOTH SPECKLE XRES CRES ADAPTIVE SCANNING ACOUSTIC OUTPUT CLEAR MENU EXIT RECALL STORE IMG IMAGE IMAGES CLIP FRAME FRAMES LOOP
    SWEEP BASE INVERT QUICK LINE LINES DENSITY GRAY GREY GRAYMAP TGC SHARP SHARPNESS BRIGHT BRIGHTNESS TOUCH PAN BODYMARK ANNOT ACOUSTICS FOCUSES FOCI CINELOOP GATING SAMPLE VOLUME BOX ROI
    RT LT AX COR OBL TRV SAG LONG BILAT RIGHT LEFT AXIAL TRANSVERSE LONGITUDINAL CORONAL OBLIQUE ANTERIOR POSTERIOR SUPERIOR INFERIOR MEDIAL LATERAL PROXIMAL
    GE VOLUSON LOGIQ VIVID PHILIPS EPIQ AFFINITI SIEMENS ACUSON MINDRAY SAMSUNG CANON TOSHIBA HITACHI ALOKA SONOSITE BUTTERFLY CLARIUS FUJIFILM ESAOTE SONOSCAPE CHISON MEDISON SONIX
    SUPERSONIC AIXPLORER ARIETTA APLIO XARIO ALPINION HERA SONOLINE ANTARES SEQUOIA ULTRASONIX TERASON CONTEC EDAN KONTRON HEALTHINEERS SYSTEMS SYSTEM
    GLAND PARATHYROID SALIVARY PAROTID SUBMANDIBULAR HILUM CORTEX CORTICAL MEDULLA MEDULLARY PYRAMID PYRAMIDS SINUS PELVICALYCEAL CALYX CALYCES CAPSULE PARENCHYMA PARENCHYMAL ECHOTEXTURE ECHOGENICITY
    LUMEN DUCT DUCTS BILE COMMON INTRAHEPATIC EXTRAHEPATIC SEGMENT SEGMENTS LOBES RETROPERITONEUM RETROPERITONEAL PERITONEAL PERITONEUM RECTUM RECTAL ANAL ANUS VAGINA VAGINAL VULVA LABIA PERINEAL PERINEUM
    INTERNAL EXTERNAL OS CANAL ENDOCERVICAL TRANSVAGINAL TRANSABDOMINAL TRANSRECTAL TRANSPERINEAL TRANSLABIAL INTRAUTERINE DEVICE IUCD IUD COIL VESICLE HEARTBEAT ACTIVITY PULSATION CHORIONIC CHORION AMNION
    CHORIOAMNIONIC DICHORIONIC MONOCHORIONIC DIAMNIOTIC MONOAMNIOTIC MEMBRANE LAMBDA CHOROID PLEXUS CAVUM SEPTI PELLUCIDI THALAMI THALAMUS CEREBELLAR TRANSCEREBELLAR ATRIAL ATRIUM NUCHA FOLD SKIN
    CALVARIUM SKULL ORBITAL NOSE MANDIBLE MAXILLA PROFILE CHEST THORAX THORACIC WALL INSERTION PYELECTASIS GENITALIA GENITAL EXTREMITIES ARM ARMS LEG LEGS MOVEMENT TONE BREATHING
    CELIAC SMA SMV ILIAC ARCUATE SEGMENTAL INTERLOBAR GSV SSV LSV PERONEAL DORSALIS PEDIS ACA PCA BASILAR
    HEMORRHAGE HAEMORRHAGE TORSION VARICOCELE HYDROCELE SPERMATOCELE EPIDIDYMITIS ORCHITIS APPENDICITIS CHOLECYSTITIS CHOLELITHIASIS NEPHROLITHIASIS URETEROCELE PYELONEPHRITIS SCAR SCARRING ATROPHY ATROPHIC
    HYPERTROPHY GOITRE GOITER ADENOMA CARCINOMA MALIGNANT BENIGN SUSPICIOUS INDETERMINATE TIRADS BIRADS LIRADS ORADS IOTA VASCULARITY AVASCULAR HYPERVASCULAR SHADOWING ENHANCEMENT REVERBERATION COMET TAIL
    ARTIFACT ARTEFACT LOCULATED LOCULATION SEPTA PAPILLARY PROJECTION MURAL SUBCHORIONIC RPOC RETAINED PRODUCTS CONCEPTION PUL MODERATE MILD SEVERE MINIMAL EXTENSIVE DIFFUSE FOCAL THICK THIN ECHOPOOR
    EXTRAUTERINE BICORNUATE SEPTATE ARCUATE UNICORNUATE DIDELPHYS RETROVERTED ANTEVERTED RETROFLEXED ANTEFLEXED VERTED FLEXED POSITION INTRAMURAL SUBSEROSAL SUBMUCOSAL SUBSEROUS SEROSAL
    OVARIAN ADNEXAL PARAOVARIAN HYDROSALPINX PYOSALPINX TUBO SALPINX SALPINGITIS ENDOMETRITIS HYPERPLASIA TRILAMINAR TRIPLE STRIPE
    SONOHYSTEROGRAM SIS HSG FOLLICULOMETRY STIMULATED ANTRAL AFC TRIGGER
    PREGNANT DEMISE EMBRYONIC DEMISE REPEAT REVIEW SCREEN SCREENING ANOMALY ANOMALIES DATING GROWTH WELLBEING BPP BIOPHYSICAL PROFILE
    CRANIAL ENDOCAVITY HIPS HIP MUSCULOSKELETAL NEONATAL PEDIATRIC PAEDIATRIC SOFT FAST SLOW TISSUE REDUCTION PERSISTENCE DYNAMIC RANGE PRINT MEASURE ANNOTATE COMMENT PATIENT SETUP BIOPSY GUIDE NEEDLE
    LUMIFY SONOS JUNIPER REDWOOD FREESTYLE HELX EVOLUTION ACCUVIX RESONA PROLOGUE VSCAN EXTEND MYLAB ALPHA CUBE ECUBE TRANSDUCER CURVED LINEAR PHASED SECTOR CONVEX ENDOVAGINAL ENDORECTAL INTRAOPERATIVE PENCIL BIPLANE
    HEMANGIOMA INDEX BIPARIETAL CIRCUMFERENCE CROWN RUMP TRANSLUCENCY FUNNELING FUNNELLING RESISTIVE PULSATILITY SYSTOLIC DIASTOLIC PEAK TIME AVERAGE MAXIMUM MINIMUM COUNT DATE DIRECTION DIRECTIONAL PRIORITY SMOOTHING
    REAL PANORAMIC EXTENDED FIELD SHEAR WAVE FUSION VISUALIZATION OPTIMIZE SAVE SEND EXPORT ARCHIVE WORKLIST GALLERY VERSION SOFTWARE BUILD MODEL SERIAL SERVICE DEMO DEMONSTRATION USER DEFAULT CUSTOM FAVOURITE FAVORITE
    NAME DOCTOR EXAMINATION STUDY SERIES IMAGE PAGE OF RECORD RECORDING STOP START PAUSE PLAY CAPTURE CAPTURED SNAPSHOT SCREEN
    VS PER FROM AT BY FOR WITHIN ABOVE BELOW NEAR LEVEL SITE SIDE BOTH EACH OTHER REST STRESS
    LUNG PLEURA BASE APEX LOBAR CONSOLIDATION BLINES BLINE PNEUMOTHORAX
    NERVE MEDIAN ULNAR SCIATIC TENDONS TENDON BURSA BURSAL SYNOVIAL SYNOVITIS CYSTS BAKER PLANTAR FASCIA SUPRASPINATUS INFRASPINATUS SUBSCAPULARIS BICEPS TRICEPS QUADRICEPS PATELLAR HAMSTRING CALF
  `.toUpperCase());
  KEEP_MORE.forEach(w => KEEP.add(w));
  // machine makers and model words: kept, and they stop a nearby "Healthcare" / "Medical" / "Diagnostic" being read as a clinic name
  const BRAND = new Set(W(`GE VOLUSON LOGIQ VIVID PHILIPS EPIQ AFFINITI SIEMENS ACUSON MINDRAY SAMSUNG CANON TOSHIBA HITACHI ALOKA SONOSITE BUTTERFLY CLARIUS FUJIFILM ESAOTE SONOSCAPE CHISON MEDISON SONIX SUPERSONIC AIXPLORER ARIETTA APLIO XARIO ALPINION HERA SONOLINE ANTARES SEQUOIA HEALTHINEERS TERASON CONTEC EDAN KONTRON`));
  const CORP = new Set(W('HEALTHCARE MEDICAL DIAGNOSTIC DIAGNOSTICS IMAGING SYSTEMS SYSTEM ULTRASOUND HEALTH TECHNOLOGIES TECHNOLOGY LTD LIMITED INC CO'));
  const IMG_MODE = new Set(W('HARMONIC COMPOUND TISSUE DOPPLER COLOR COLOUR POWER CONTRAST SPECKLE SONOCT REAL REALTIME TIME CLEAR PANORAMIC EXTENDED FIELD VIEW ELASTO ELASTOGRAPHY SHEAR WAVE'));

  // ---------- things that look like a person's name ----------
  const NAMES = new Set(W(`
    JAMES JOHN ROBERT MICHAEL WILLIAM DAVID RICHARD JOSEPH THOMAS CHARLES CHRISTOPHER DANIEL MATTHEW ANTHONY MARK DONALD STEVEN PAUL ANDREW JOSHUA KENNETH KEVIN BRIAN GEORGE TIMOTHY RONALD EDWARD JASON JEFFREY RYAN JACOB GARY NICHOLAS ERIC JONATHAN STEPHEN LARRY JUSTIN SCOTT BRANDON BENJAMIN SAMUEL GREGORY ALEXANDER PATRICK FRANK RAYMOND JACK DENNIS JERRY TYLER AARON JOSE ADAM NATHAN HENRY PETER ZACHARY DOUGLAS HAROLD KYLE ARTHUR GERALD ALBERT LAWRENCE JESSE DYLAN BRYAN JOE BILLY BRUCE GABRIEL WILLIE ROGER JUAN RALPH WAYNE LOUIS ROY EUGENE RUSSELL BOBBY MASON PHILIP HARRY LUKE OLIVER NOAH LIAM ETHAN LOGAN OWEN ISAAC ELIJAH CALEB
    MARY PATRICIA JENNIFER LINDA ELIZABETH BARBARA SUSAN JESSICA SARAH KAREN LISA NANCY BETTY MARGARET SANDRA ASHLEY KIMBERLY EMILY DONNA MICHELLE DOROTHY CAROL AMANDA MELISSA DEBORAH STEPHANIE REBECCA SHARON LAURA CYNTHIA KATHLEEN AMY ANGELA SHIRLEY ANNA BRENDA PAMELA EMMA NICOLE HELEN SAMANTHA KATHERINE CHRISTINE DEBRA RACHEL CAROLYN JANET CATHERINE MARIA HEATHER DIANE RUTH JULIE OLIVIA JOYCE VIRGINIA VICTORIA KELLY LAUREN CHRISTINA JOAN EVELYN JUDITH MEGAN CHERYL ANDREA HANNAH JACQUELINE MARTHA GLORIA TERESA SARA JANICE JULIA MARIE MADISON GRACE JUDY THERESA BEVERLY DENISE MARILYN AMBER DANIELLE ROSE BRITTANY DIANA ABIGAIL JANE LORI ALEXIS KAYLA CHARLOTTE AMELIA ISABELLA SOPHIA MIA HARPER EVELYN FATIMA AISHA AMINA ZAINAB KHADIJA MARYAM
    AKOSUA AMA ABENA AKUA ADWOA YAA EFUA ESI AFUA AMMA ABA SERWAA GIFTY COMFORT PATIENCE PRISCILLA FELICIA GLADYS VIDA MAVIS BEATRICE BERNICE DORCAS EUNICE FLORENCE GRACE JOYCE JOSEPHINE LYDIA MABEL MILLICENT NAOMI PEARL PORTIA REGINA RITA SYLVIA THERESA VERONICA WINIFRED
    KWAME KOFI KWABENA KWAKU YAW KWASI KOJO FIIFI KWEKU EKOW NANA KOFI KWADWO KWAKU YAW EBO PAPA ISAAC EMMANUEL SAMUEL ERNEST FRANCIS GODFRED KINGSLEY NANA OBED RANSFORD SOLOMON STEPHEN YAKUBU ABDUL IBRAHIM MOHAMMED MOHAMED MUHAMMAD AHMED ALI HASSAN HUSSEIN OMAR UMAR USMAN YUSUF SALIFU ISSAH ABUBAKAR
    MENSAH OWUSU BOATENG ASANTE ADDO OSEI APPIAH AGYEMAN AMOAH ANKRAH ANTWI ARTHUR ASAMOAH ATTA BAFFOUR BEDIAKO DARKO DONKOR DUODU FOSU GYAMFI GYASI MARFO NKRUMAH NTIM OFORI OPOKU OWUSU-ANSAH PREMPEH QUAYE QUARTEY SARPONG TETTEH YEBOAH ACHEAMPONG ADJEI ADJEI AMPONSAH AKOTO AMANKWAH
    SMITH JOHNSON WILLIAMS BROWN JONES GARCIA MILLER DAVIS RODRIGUEZ MARTINEZ HERNANDEZ LOPEZ GONZALEZ WILSON ANDERSON TAYLOR MOORE JACKSON MARTIN LEE PEREZ THOMPSON WHITE HARRIS SANCHEZ CLARK RAMIREZ LEWIS ROBINSON WALKER YOUNG ALLEN KING WRIGHT SCOTT TORRES NGUYEN HILL FLORES GREEN ADAMS NELSON BAKER HALL RIVERA CAMPBELL MITCHELL CARTER ROBERTS PHILLIPS EVANS TURNER PARKER COLLINS EDWARDS STEWART MORRIS MURPHY COOK ROGERS MORGAN COOPER PETERSON REED BAILEY BELL GOMEZ KELLY HOWARD WARD COX DIAZ RICHARDSON WOOD WATSON BROOKS BENNETT GRAY JAMES REYES CRUZ HUGHES PRICE MYERS LONG FOSTER SANDERS ROSS MORALES POWELL SULLIVAN RUSSELL ORTIZ JENKINS GUTIERREZ PERRY BUTLER BARNES FISHER HENDERSON COLEMAN SIMMONS PATTERSON JORDAN REYNOLDS HAMILTON GRAHAM KIM GONZALES ALEXANDER RAMOS WALLACE GRIFFIN WEST COLE HAYES CHAVEZ GIBSON BRYANT ELLIS STEVENS MURRAY FORD MARSHALL OWENS MCDONALD HARRISON RUIZ KENNEDY WELLS ALVAREZ WOODS MENDOZA CASTILLO OLSON WEBB WASHINGTON TUCKER FREEMAN BURNS HENRY VASQUEZ SNYDER SIMPSON CRAWFORD JIMENEZ PORTER MASON SHAW GORDON WAGNER HUNTER ROMERO HICKS DIXON HUNT PALMER ROBERTSON BLACK HOLMES STONE MEYER BOYD MILLS WARREN FOX ROSE RICE MORENO SCHMIDT PATEL KHAN SINGH KUMAR SHARMA GUPTA SHAH ALI AHMED HUSSAIN IQBAL AKHTAR BEGUM AHMAD MALIK OKAFOR OKONKWO ADEBAYO ABDI WANG LI ZHANG CHEN LIU YANG HUANG ZHAO WU ZHOU TAN NG LIM OKORO NWOSU ADEYEMI BALOGUN IBRAHIM OKAFOR EZE NNAMDI IGWE
    WEI LING XIAO JING YING HUI FANG LEI MING HONG YAN TING CHUN HAO
    JIE LUO XU GUO CHOI JUNG YOON KWON HWANG AHN TANAKA SATO SUZUKI WATANABE
    ITO YAMAMOTO NAKAMURA KOBAYASHI KATO NGUYEN TRAN PHAM HOANG PHAN VU DANG BUI NGO
    DUONG HUONG LINH HANH REDDY NAIR IYER JOSHI VERMA MEHTA DESAI BANERJEE CHATTERJEE MUKHERJEE
    GHOSH KAPOOR MALHOTRA BHATT AGARWAL JAIN CHOPRA SETHI ARORA BAJWA CHAUDHRY CHAUDHARY BUTT SIDDIQUI
    QURESHI SHEIKH RAZA ANSARI MIRZA NAWAZ BASHIR RAHMAN HOSSAIN UDDIN KHATUN AKTER NOWAK KOWALSKI
    WISNIEWSKI WOJCIK KOWALCZYK KAMINSKI LEWANDOWSKI ZIELINSKI SZYMANSKI WOZNIAK DABROWSKI KOZLOWSKI JANKOWSKI MAZUR KRAWCZYK PIOTR
    PAWEL TOMASZ MAREK KRZYSZTOF ANDRZEJ AGNIESZKA KATARZYNA MAGDALENA JOANNA IVANOV PETROV SMIRNOV KUZNETSOV POPOV
    VASILIEV SOKOLOV MIKHAILOV NOVIKOV FEDOROV MOROZOV VOLKOV ALEXEEV LEBEDEV SEMENOV EGOROV PAVLOV KOZLOV STEPANOV
    NIKOLAEV ORLOV ANDREEV MAKAROV NIKITIN ZAKHAROV ROSSI RUSSO FERRARI ESPOSITO BIANCHI ROMANO COLOMBO RICCI
    MARINO GRECO BRUNO GALLO CONTI DE LUCA GIORDANO MANCINI RIZZO LOMBARDI MORETTI SILVA SANTOS
    FERREIRA PEREIRA OLIVEIRA RODRIGUES ALVES GOMES MARTINS RIBEIRO CARVALHO MULLER SCHMIDT SCHNEIDER FISCHER WEBER
    MEYER WAGNER BECKER SCHULZ HOFFMANN SCHAEFER BAUER RICHTER SCHROEDER NEUMANN SCHWARZ ZIMMERMANN KRUEGER HOFMANN
    HARTMANN SCHMITT WERNER KRAUSE MEIER LEHMANN OKOYE NWANKWO UCHE CHUKWU ADEWALE ADEKUNLE AJAYI AKINTOLA
    BABATUNDE BELLO DANJUMA EZEKIEL FOLASHADE HASSAN IDRIS JIMOH LAWAL MOHAMMED MUSA NNEKA OLADIPO OLUWASEUN
    SULEIMAN TUNDE USMAN YAKUBU ZAINAB CHINEDU CHIDINMA CHIOMA NKECHI NGOZI AMAKA SERWAA AGYEI AGYEMANG
    BONSU DANSO ENNIN FRIMPONG KORANTENG LARTEY OFFEI OTOO PAINTSIL QUAINOO SAKYI TAGOE TWUM WIREDU
    YIADOM ZAKARIA ABUKARI AMPADU ANSAH ASARE ASIEDU BADU BANSAH BLAY BOADU BOAMAH BONNAH DADZIE
    DZIFA DZORGBENYUIE GBEDEMAH MOHAMED ABDULLAH ABDALLA ABDELRAHMAN AHMED ELSAYED NASSER SALEH YOUSSEF HADDAD KHOURY
    NASRALLAH FARAH WARSAME MOHAMUD HERSI
  `));
  const NAME_STOP = new Set(W('THE AND FOR WITH FROM NOT ALL NEW OLD TOP END SET OFF RUN BIT'));

  const PROBE = /^[A-Z]{0,4}\d{1,2}(?:-\d{1,2})?[A-Z]{0,3}(?:-[A-Z0-9]{1,3})?$/;          // C5-1, L12-3, IC5-9-D, 4C, RAB6-D, E10
  const FACILITY = W('HOSPITAL HOSP POLYCLINIC CLINIC CLINICS MEDICAL MEDICALS MEDICINE CENTRE CENTER CENTRES CENTERS HEALTH HEALTHCARE INFIRMARY SURGERY IMAGING DIAGNOSTIC DIAGNOSTICS MATERNITY LABS LABORATORY INSTITUTE UNIVERSITY TRUST NHS SPECIALIST SPECIALISTS SERVICES LTD LIMITED INC LLC PLC FOUNDATION FERTILITY HOSPITALS POLYCLINICS TEACHING REGIONAL DISTRICT MUNICIPAL GENERAL ROYAL MISSION CATHOLIC METHODIST PRESBYTERIAN ADVENTIST MEMORIAL WOMENS CHILDRENS WELLNESS SCANS SCANNING RADIOLOGY DEPT DEPARTMENT');
  const FAC_STRONG = new Set(W('HOSPITAL HOSP POLYCLINIC CLINIC CLINICS MEDICAL INFIRMARY SURGERY IMAGING DIAGNOSTIC DIAGNOSTICS MATERNITY INSTITUTE UNIVERSITY TRUST NHS SPECIALIST LTD LIMITED INC LLC PLC FOUNDATION FERTILITY HOSPITALS POLYCLINICS HEALTHCARE WELLNESS CENTRE CENTER CENTRES CENTERS LABORATORY'));
  const FAC_ALL = new Set(FACILITY);
  // v10: an ambiguous label ("OP", "BY", "USER") only counts when what follows really looks like a name
  const NAME_LBL = /^(NAME|NAMES|PATIENT|PATIENTS|PT|PAT|PTNAME|DR|DR\.|DOCTOR|REF|REF\.|REFERRER|REFERRING|REFDR|PHYSICIAN|PHYS|OPERATOR|OPER|OP|SONOGRAPHER|SONOG|SONO|TECH|TECHNICIAN|PERFORMED|PERF|BY|MR|MRS|MS|MISS|PROF|NURSE|MIDWIFE|SURNAME|FIRSTNAME|FORENAME|USER|READER|REPORTER|EXAMINER|INITIALS)$/;
  const NAME_LBL_AMBIG = /^(OP|OPER|BY|USER|TECH|PERF|PERFORMED|SONO|READER|REPORTER|EXAMINER|INITIALS|DR|DR\.)$/;
  // v12: a name after one of these labels is a member of staff (sonographer / operator / referrer), not the patient. Its box gets the
  // 'sonographer' category, which the 'Blank out sonographer's name' switch can reveal. Patient identifiers never can.
  const STAFF_LBL = /^(DR|DR\.|DOCTOR|REF|REF\.|REFERRER|REFERRING|REFDR|PHYSICIAN|PHYS|OPERATOR|OPER|OP|SONOGRAPHER|SONOG|SONO|TECH|TECHNICIAN|PERFORMED|PERF|BY|PROF|NURSE|MIDWIFE|USER|READER|REPORTER|EXAMINER|INITIALS)$/;
  // v12: small words that join the parts of one clinic name ('Window to the Womb', 'Centre for Fetal Care', 'Queen Charlotte's and Chelsea')
  const CONNECT = /^(TO|THE|OF|AT|IN|AND|&|FOR|BY|ON|-|–|\/|ST\.?)$/;
  // v12: machine settings whose value OCR can misread as a clock time ('PI 11.00' read as 'PI 11:00'): never a time of day
  const SETTING_BEFORE = new Set(W('PI RI MI TI TIS TIB TIC GN GAIN DR DYN FR FPS PRF WF SV AO PWR POWER FRQ FREQ HZ DB CRI SRI PRS PRC'));
  // v12: clinic and scan-studio names that are made of ordinary words (so no word in them looks like a clinic on its own)
  const KNOWN_CLINICS = ['WINDOW TO THE WOMB', 'BABYBOND', 'BABY BOND', 'ULTRASOUND DIRECT', 'SNEAK PEEK', 'BABY SCAN STUDIO', 'CENTRE FOR FETAL CARE', 'FETAL MEDICINE CENTRE', 'LONDON ULTRASOUND CENTRE', 'THE ULTRASOUND SUITE', 'FIRST SCAN'];
  const ID_LBL = /^(ID|IDS|PID|MRN|MR#|MRN#|UR|URN|NHS|CHI|HOSPNO|HOSP|NO|NO\.|NUM|NUMBER|ACC|ACC#|ACC\.|ACCESSION|ACCNO|EXAM#|STUDY|STUDYID|ENCOUNTER|CASE|FOLIO|REG|REGNO|INS|POLICY|PHONE|TEL|MOB|MOBILE|ADDR|ADDRESS|EMAIL|NIN|SSN|PASSPORT|#)$/;
  const PERS_LBL = /^(DOB|D\.O\.B|D\.O\.B\.|BIRTH|BIRTHDATE|BORN)$/;                    // v10: age, sex, weight, height, BMI and parity are not identifiers
  const DATE_LBL = /^(DATE|DATED|LMP|EDD|EDC|DOB|D\.O\.B|D\.O\.B\.|EXAM|EXAMDATE|STUDYDATE|SCAN|SCANDATE|TIME|ON|DUE|BIRTH|VISIT)$/;
  const DATE_LBL_REDACT = /^(DATE|DATED|DOB|D\.O\.B|D\.O\.B\.|EXAMDATE|STUDYDATE|SCANDATE|BIRTH|VISIT)$/;   // labels covered with the date; LMP / EDD / EXAM / SCAN / TIME stay readable
  const MONTHS = 'JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUNE?|JULY?|AUG(?:UST)?|SEP(?:T(?:EMBER)?)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?';
  const validDMY = (a, b, y) => a >= 1 && b >= 1 && ((a <= 31 && b <= 12) || (a <= 12 && b <= 31)) && (String(y).length === 2 || (+y >= 1900 && +y <= 2100));
  // each entry: regex + optional validator on the match groups (v10: no more "any three numbers with dots" dates)
  const DATE_RE = [
    {re: /\b(\d{1,2})\s?([\/.\-])\s?(\d{1,2})\s?\2\s?(\d{2}|\d{4})\b/g, ok: m => validDMY(+m[1], +m[3], m[4])},                // 12/03/2026, 03.12.26, 12-3-26
    {re: /\b((?:19|20)\d{2})\s?([\/.\-])\s?(\d{1,2})\s?\2\s?(\d{1,2})\b/g, ok: m => +m[3] >= 1 && +m[3] <= 12 && +m[4] >= 1 && +m[4] <= 31},   // 2026-03-12
    {re: new RegExp(`\\b\\d{1,2}(?:ST|ND|RD|TH)?[\\s\\-\\/.,]*(?:${MONTHS})[\\s\\-\\/.,]*(?:\\d{4}|\\d{2})\\b`, 'gi')},       // 12-Mar-2026, 12 MAR 26
    {re: new RegExp(`\\b(?:${MONTHS})[\\s\\-\\/.,]*\\d{1,2}(?:ST|ND|RD|TH)?,?[\\s\\-\\/.,]*(?:\\d{4}|\\d{2})\\b`, 'gi')},       // Mar 12, 2026
    {re: new RegExp(`\\b(?:${MONTHS})[\\s\\-\\/.,]+(?:19|20)\\d{2}\\b`, 'gi')},                                                // MAR 2026
    {re: /\b(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\b/g},                                                     // 20260312 (DICOM DA)
    {re: /\b(?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])(?:19|20)\d{2}\b/g},                                                     // 12032026
  ];
  const TIME_RE = [
    {re: /\b(\d{1,2})\s?[:h]\s?(\d{2})(?:\s?:\s?(\d{2}))?(?:\s?[AP]\.?M\.?)?\b/gi, ok: m => +m[1] <= 23 && +m[2] <= 59 && (m[3] == null || +m[3] <= 59)},
    {re: /\b(\d{1,2})\s?[AP]\.?M\b/gi, ok: m => +m[1] >= 1 && +m[1] <= 12},
  ];
  const ID_RE = [/\b\d{3}\s\d{3}\s\d{4}\b/g];                                                                                 // NHS number written 123 456 7890
  const UNIT = '(?:CM\\/S|M\\/S|MM\\/S|CM2|CM3|MM2|MM3|CM²|CM³|MM²|MMHG|KPA|BPM|MHZ|KHZ|HZ|DB|ML|CC|CM|MM|MS|SEC|KG|GR|G|LB|OZ|%|S|M|W|D|°|DEG|X)';
  const NUM = '\\d+(?:[.,]\\d+)?', SGN = '[<>~±+\\-−–]?';
  const MEAS_TOKEN = [
    new RegExp(`^${SGN}${NUM}${UNIT}$`, 'i'),                                    // 2.34cm, 145bpm, 12%, -45.2cm/s
    new RegExp(`^${SGN}${NUM}\\/${NUM}${UNIT}?$`, 'i'),                          // 5.0/2.5MHz, 120/80, 2.4/3.1 (one slash only: dates need a year)
    /^\d{1,2}\s?W\s?\+?\s?\d\s?D?$/i, /^\d{1,2}W$/i, /^\d{1,2}D$/i,           // 12w3d, 12w+3d, 12w
    /^\d{1,2}\+\d{1,2}$/, /^\d{1,2}[+x×]$/i, /^[+x×]\d{1,2}$/i,               // 20+3 (gestational age), 1+, 2x
    /^\(?[±+]\s?\d{1,2}[WD](?:\d[D])?\)?$/i,                                    // (±1w2d)
    /^[<>~±+\-−–]?\d+[.,]\d+$/,                                                  // plain decimals: 1.23, 0,65, -4.5
    /^(?:D|L|W|H|M|A|V|C|P|DIST|AREA|VOL)[1-9]$/i,                               // D1 L2 W3 M1
    /^\d{1,2}[/:]\d{1,2}$/,                                                      // 1/3 slice counters, ratios like 3:1 (dates need a year)
    /^[+x×.·:|\-=_*#\/\\()[\]<>]+$/i,                                            // caliper and cursor glyphs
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
    // fuzzy match for half-read words ('LIVFR'). v10: the first letter must agree, and a known name is never fuzzy-matched ('Grace' is not 'TRACE')
    if (b.length >= 5 && /^[A-Z0-9|]+$/.test(b) && !NAMES.has(b)) { const f = OCR_FIX(b), m = b.length >= 8 ? 2 : 1; return KEEP_LONG.some(k => k[0] === f[0] && lev(f, k, m) <= m); }
    return false;
  }
  function isFacility(tok) {
    const b = bare(tok).replace(/['’]S$/, 'S').replace(/[^A-Z0-9]/g, ''); if (b.length < 3) return 0;
    if (FAC_STRONG.has(b)) return 2; if (FAC_ALL.has(b)) return 1;
    if (b.length >= 6) { const f = OCR_FIX(b); for (const k of FAC_STRONG) if (k.length >= 6 && lev(f, k, 1) <= 1) return 2; }
    return 0;
  }
  const isMeasCore = b => MEAS_TOKEN.some(r => r.test(b));
  const isMeasTok = t => {               // also readouts OCR glued together: 'GA-12w3d', 'D1:2.34cm', 'BPD=2.45cm', 'HR156'
    const b = clean(t).replace(/¢/g, 'C'); if (isMeasCore(b)) return true;     // OCR reads 'cm' as '¢m'
    return [/^([A-Z]{1,6}|[A-Z]\/[A-Z])[-:=]?(\d.*)$/, /^([A-Z]{1,4}\d)[-:=.]?(\d.*)$/].some(re => {   // 'D1.2.34cm' (space read as a dot)
      const m = b.match(re); return !!(m && (KEEP.has(m[1]) || /^[DLWHMAV]\d$/.test(m[1])) && (isMeasCore(m[2]) || /^\d{1,4}$/.test(m[2])));
    });
  };
  const isAlpha = t => /^[A-Za-z][A-Za-z'’\-.]*[A-Za-z.]?$/.test(String(t).replace(/[,;:]$/, ''));
  const isCapWord = t => { const s = String(t).replace(/[,;:.]+$/, ''); return /^[A-Z][A-Za-z'’\-]{1,}$/.test(s); };
  const isInitial = t => /^[A-Z]\.?$/.test(String(t).replace(/,$/, ''));
  const digits = t => (String(t).match(/\d/g) || []).length;
  const letters = t => (String(t).match(/[A-Za-z]/g) || []).length;
  const hasVowel = t => /[AEIOUYaeiouy]/.test(t);
  const isBrand = t => BRAND.has(bare(t));

  // ---------- grouping OCR words into phrases (same line, small gaps) ----------
  function groupLines(words) {
    const ws = words.filter(w => w && w.w > 0 && w.h > 0 && String(w.text || '').trim()).map(w => ({...w, text: String(w.text).trim()}));
    ws.sort((a, b) => (a.y + a.h / 2) - (b.y + b.h / 2) || a.x - b.x);
    // v10: first cluster into rows by height (so a word whose box is a pixel taller is not processed before its left-hand neighbour), then split each row by gaps
    const rows = [];
    for (const w of ws) {
      const cy = w.y + w.h / 2; let row = null;
      for (const R of rows) { const rc = (R.y0 + R.y1) / 2, rh = Math.max(R.y1 - R.y0, w.h); if (Math.abs(rc - cy) <= rh * 0.55) { row = R; break; } }
      if (row) { row.words.push(w); row.y0 = Math.min(row.y0, w.y); row.y1 = Math.max(row.y1, w.y + w.h); } else rows.push({words: [w], y0: w.y, y1: w.y + w.h});
    }
    const lines = [];
    for (const R of rows) {
      R.words.sort((a, b) => a.x - b.x);
      let cur = null;
      for (const w of R.words) {
        const last = cur && cur.words[cur.words.length - 1], lh = last ? Math.max(last.h, w.h) : 0, gap = last ? w.x - (last.x + last.w) : 0;
        if (cur && gap <= lh * 1.6 && gap >= -lh * 0.8) {
          cur.words.push(w); const x0 = Math.min(cur.x, w.x), y0 = Math.min(cur.y, w.y); cur.w = Math.max(cur.x + cur.w, w.x + w.w) - x0; cur.h = Math.max(cur.y + cur.h, w.y + w.h) - y0; cur.x = x0; cur.y = y0;
        } else { cur = {x: w.x, y: w.y, w: w.w, h: w.h, words: [w]}; lines.push(cur); }
      }
    }
    return lines;
  }

  // ---------- tagging one phrase ----------
  const REDACT = new Set(['NAME', 'DATE', 'TIME', 'ID', 'FACILITY', 'PERSONAL', 'TEXT']);
  function tagLine(line, zone) {
    const strict = zone !== 'sector';     // header / footer band and the margins around the scan: where patient banners live
    const toks = line.words.map(w => ({w, t: w.text, u: clean(w.text), tag: null, strong: false, why: ''}));
    const n = toks.length;
    // joined string with token offsets, for patterns that cross word boundaries (12 MAR 26, 123 456 7890)
    let s = '', offs = [];
    toks.forEach((k, i) => { if (i) s += ' '; offs.push([s.length, s.length + k.t.length]); s += k.t; });
    const markRange = (a, b, tag) => { offs.forEach(([x0, x1], i) => { if (x1 > a && x0 < b && !toks[i].strong) { toks[i].tag = tag; toks[i].strong = true; toks[i].why = 'pattern'; } }); };
    const scan = (list, tag) => { for (const e of list) { const r = e.re || e; r.lastIndex = 0; let m; while ((m = r.exec(s))) { if (!e.ok || e.ok(m)) markRange(m.index, m.index + m[0].length, tag); if (m[0].length === 0) r.lastIndex++; } } };
    scan(DATE_RE, 'DATE'); scan(TIME_RE, 'TIME'); scan(ID_RE, 'ID');
    // v12: a 'time' straight after a machine setting, or followed by '- 3.60' (a range), is the setting's value: 'HI M PI 11.00 - 3.60'
    for (let i = 0; i < n; i++) {
      const k = toks[i]; if (k.tag !== 'TIME' || k.why !== 'pattern') continue;
      const pv = toks[i - 1], nx = toks[i + 1], nx2 = toks[i + 2];
      const setBefore = pv && SETTING_BEFORE.has(bare(pv.t));
      const rangeAfter = (nx && /^[-–~]$/.test(nx.t) && nx2 && /^\d+([.,]\d+)?$/.test(nx2.t)) || (nx && /^[-–]\d+([.,]\d+)?$/.test(nx.t));
      if (setBefore || rangeAfter) { k.tag = 'MEAS'; k.strong = false; k.why = 'setting-value'; }
    }
    // v12: known clinic names made of ordinary words
    { const S = s.toUpperCase();
      for (const ph of KNOWN_CLINICS) for (let at = S.indexOf(ph); at >= 0; at = S.indexOf(ph, at + 1)) {
        const end = at + ph.length; if ((at && /[A-Z0-9]/.test(S[at - 1])) || (end < S.length && /[A-Z0-9]/.test(S[end]))) continue;
        offs.forEach(([x0, x1], i) => { if (x1 > at && x0 < end && !toks[i].strong) { toks[i].tag = 'FACILITY'; toks[i].strong = true; toks[i].why = 'known-clinic'; } });
      } }
    // per-token patterns
    for (let i = 0; i < n; i++) {
      const k = toks[i], u = k.u, b = bare(k.t);
      if (k.strong) continue;
      if (/\^/.test(k.t) && /[A-Za-z]{2}/.test(k.t)) { k.tag = 'NAME'; k.strong = true; k.why = 'dicom-name'; continue; }   // MENSAH^AKOSUA
      if (/@/.test(k.t) || /^\+?\d[\d\s\-]{8,}$/.test(k.t) && !/^(?:19|20)\d{2}-\d{2}-\d{2}$/.test(k.t)) { k.tag = 'ID'; k.strong = true; k.why = 'contact'; continue; }
      const meas = isMeasTok(k.t);
      if (!meas) {
        const d = digits(u), L = letters(u);
        const idLike = (d >= 6 && !/[.,]/.test(u)) ||                                                         // 4471029, 20261211-0042
          (d >= 4 && L >= 1 && /\d[A-Z]|[A-Z]\d/.test(u) && !PROBE.test(u) && !(L <= 3 && KEEP.has(u.replace(/[^A-Z]/g, '')))) ||   // P123456, MRN99821, KB0048392
          (/^\d{2,}[\/\-]\d{2,}([\/\-]\d+)*$/.test(u) && d >= 7) ||                                           // 0099-4471, 12-345-6789 (a short pair like 120/80 is a reading)
          (/^[A-Z]{2,5}[\/\-]\d{2,}/.test(u) && d >= 4 && !KEEP.has(u.match(/^[A-Z]+/)[0]));                   // KBTH/22/7781
        if (idLike) { k.tag = 'ID'; k.strong = true; k.why = 'long-number'; continue; }
      }
      if (meas || UNIT_ONLY.test(u)) { k.tag = 'MEAS'; continue; }
      if (inKeep(k.t) || PROBE.test(b) || isBrand(k.t)) { k.tag = 'LABEL'; continue; }
      const f = isFacility(k.t); if (f) { k.tag = f === 2 ? 'FACILITY' : 'FAC?'; k.strong = f === 2; k.why = 'facility'; continue; }
    }
    // a facility word beside a machine maker or imaging mode is part of the machine text ('GE Healthcare', 'Compound Imaging', 'Diagnostic Ultrasound'), not a clinic
    for (let i = 0; i < n; i++) {
      const k = toks[i]; if (k.tag !== 'FACILITY' && k.tag !== 'FAC?') continue;
      const b = bare(k.t), near = d => { for (let j = Math.max(0, i - d); j <= Math.min(n - 1, i + d); j++) if (j !== i && (isBrand(toks[j].t) || /^(ULTRASOUND|SYSTEMS?)$/.test(bare(toks[j].t)))) return true; return false; };
      if ((CORP.has(b) && near(2)) || (b === 'IMAGING' && i > 0 && (IMG_MODE.has(bare(toks[i - 1].t)) || KEEP.has(bare(toks[i - 1].t)))) || (b === 'MEDICAL' && near(2)))
        { k.tag = 'LABEL'; k.strong = false; k.why = 'machine-text'; }
    }
    // measurement label + value pairs: a short token or keep word right before a number is part of a readout (D1 2.34 cm, Gn 54)
    for (let i = 0; i < n; i++) {
      const k = toks[i]; if (k.tag) continue;
      const nx = toks[i + 1], pv = toks[i - 1];
      if (/^\d{1,5}$/.test(k.u) && pv && (pv.tag === 'LABEL' || pv.tag === 'MEAS')) { k.tag = 'MEAS'; continue; }
      if (/^\d{1,5}$/.test(k.u) && nx && (nx.tag === 'MEAS' && UNIT_ONLY.test(nx.u))) { k.tag = 'MEAS'; continue; }
      if (k.u.length <= 3 && /^[A-Z0-9]+$/.test(k.u) && nx && nx.tag === 'MEAS' && !REDACT.has(nx.tag)) { k.tag = 'MEAS'; k.why = 'meas-label'; continue; }
    }
    // label-driven tags: NAME:, ID:, DOB: ... the label and what follows it on the phrase
    const isLbl = (u, re) => re.test(u.replace(/[:.=]+$/, '').replace(/^#/, '')) || re.test(u.replace(/:$/, ''));
    const isVal = q => q.tag === 'MEAS' || (q.tag === 'LABEL' && !isInitial(q.t));       // a readout or dictionary word ends a value (initials may belong to a name)
    for (let i = 0; i < n; i++) {
      const k = toks[i], u = k.u;
      if (k.strong && k.tag !== 'FACILITY') continue;
      const lu = u.replace(/[:=]+$/, ''), colon = /[:=]$/.test(u), nx = toks[i + 1];
      let tag = null;
      if (isLbl(lu, NAME_LBL) && !(lu === 'BY' && i === 0) && !(lu === 'NO')) tag = 'NAME';
      else if (isLbl(lu, PERS_LBL)) tag = 'PERSONAL';
      else if (isLbl(lu, ID_LBL) && (lu !== 'NO' || (toks[i-1] && /^(HOSP|PT|PATIENT|ACC|EXAM|STUDY|REG|FILE|CARD|FOLIO|UR|CASE)\.?$/.test(toks[i-1].u)) || (nx && /\d/.test(nx.u)))) tag = 'ID';
      if (tag === 'NAME' && /^REF\.?$/.test(lu) && nx && /\d/.test(nx.u) && !/[A-Za-z]{3}/.test(nx.u)) tag = 'ID';   // 'Ref: 998877' is a reference number
      if (tag === 'ID' && /^(CHI|HOSP|UR|REG|INS|CASE|STUDY)$/.test(lu) && !colon && !(nx && digits(nx.u) >= 3)) tag = null;   // 'CHI' / 'STUDY' alone are imaging words
      if (!tag) continue;
      const hasVal = i + 1 < n;
      if (tag === 'NAME' && hasVal && !/[A-Za-z]{2}/.test(nx.t) && !/^[A-Z]\.?$/.test(nx.t)) continue;   // 'DR 66' is dynamic range, not a doctor
      if (tag === 'NAME' && hasVal && NAME_LBL_AMBIG.test(lu) && !colon && (isVal(nx) && !isInitial(nx.t) || inKeep(nx.t) && !isInitial(nx.t) || nx.tag === 'FACILITY')) continue;   // 'OP MODE', 'DR ...' without a name
      if (tag === 'NAME' && hasVal && !colon && !isInitial(nx.t) && (nx.tag === 'MEAS' || isMeasTok(nx.t))) continue;
      if (!hasVal && !/[:=]$/.test(u) && tag !== 'NAME') continue;
      if (!hasVal && tag === 'NAME' && !/[:=]$/.test(u)) continue;      // a lone 'Dr' / 'DR' (dynamic range) with nothing after it hides nothing
      k.tag = tag; k.strong = true; k.why = 'label';
      const staff = tag === 'NAME' && STAFF_LBL.test(lu); if (staff) k.role = 'staff';
      // take the value: following tokens until another label, a readout or a dictionary word
      let taken = 0;
      for (let j = i + 1; j < n; j++) {
        const q = toks[j], qu = q.u.replace(/[:=]+$/, '');
        if (q.strong && q.tag !== tag) break;
        if (j > i + 1 && (isLbl(qu, NAME_LBL) && qu !== 'BY' || isLbl(qu, ID_LBL) && qu !== 'NO' || isLbl(qu, PERS_LBL) || isLbl(qu, DATE_LBL))) break;
        if (tag === 'NAME') {
          if (taken >= 4) break;
          if (taken >= 1 && isVal(q) && !NAMES.has(qu)) break;                                                   // 'Name: JOHN OB MI 0.8' stops at OB
          if (taken === 0 && q.tag === 'MEAS' && !/[A-Za-z]{2}/.test(q.t) && !isInitial(q.t)) break;
          if (!/[A-Za-z]/.test(q.t) && !/^[,.\-']+$/.test(q.t)) break;
        } else if (tag === 'ID') {
          if (isVal(q) && !(taken === 0 && digits(q.u) >= 3)) break;                                              // 'ID 123456 MI 0.8' stops at MI
          if (/^(ADDR|ADDRESS)$/.test(lu)) { if (taken >= 5 || isVal(q)) break; }
          else if (!/\d/.test(q.u) && !(taken === 0 && /[:=]$/.test(u) && /^[A-Z0-9\-\/]{4,}$/.test(q.u) && !inKeep(q.t))) break;   // value tokens carry a digit
          else if (taken >= 4) break;
        } else if (tag === 'PERSONAL') {
          if (isVal(q) || taken >= 3) break;
        }
        q.tag = tag; q.strong = true; q.why = 'after-label'; if (staff) q.role = 'staff'; taken++;
      }
    }
    // date labels right before a date (DOB 19900514, Date: 12/03/2026). v10: LMP / EDD / EXAM / SCAN / TIME stay readable, only the date is covered
    for (let i = 0; i + 1 < n; i++) { const k = toks[i], nx = toks[i + 1]; if (nx.tag === 'DATE' && isLbl(k.u.replace(/[:=]+$/, ''), DATE_LBL_REDACT)) { k.tag = 'DATE'; k.strong = true; k.why = 'date-label'; } }
    // facility: the facility word plus its neighbouring words that aren't measurements (TEMA POLYCLINIC, Ridge Hospital Accra)
    const GLUE = /^(OF|AND|&|THE|FOR|ST\.?|AT)$/;
    for (let i = 0; i < n; i++) {
      const k = toks[i]; if (k.tag !== 'FACILITY') continue;
      k.strong = true;
      for (const dir of [-1, 1]) { let steps = 0; for (let j = i + dir; j >= 0 && j < n && steps < 4; j += dir, steps++) {
        const q = toks[j]; if (q.tag === 'MEAS' || (q.strong && q.tag !== 'FACILITY')) break;
        if (q.tag === 'LABEL' && !GLUE.test(bare(q.t)) && !FAC_ALL.has(bare(q.t))) break;      // ('General' is a preset word but 'General Hospital' is a clinic)                // v10: a setting or anatomy word next to a clinic name is not part of it
        if (!/[A-Za-z]/.test(q.t) && !/^[&,\-.]+$/.test(q.t)) break;
        q.tag = 'FACILITY'; q.strong = true; q.why = 'facility-phrase';
      } }
    }
    // v12: a clinic phrase that ends on a connector ('Centre for' | 'Fetal Care') carries on over the capitalised words after it (band only)
    for (let i = 0; strict && i < n; i++) {
      if (toks[i].tag !== 'FACILITY' || !CONNECT.test(bare(toks[i].t)) || (toks[i + 1] && toks[i + 1].tag === 'FACILITY')) continue;
      for (let j = i + 1, steps = 0; j < n && steps < 3; j++, steps++) {
        const q = toks[j]; if (q.strong || !/^[A-Z][a-z'’]+[a-z]$/.test(String(q.t).replace(/[,.]$/, '')) || isBrand(q.t)) break;
        q.tag = 'FACILITY'; q.strong = true; q.why = 'facility-phrase';
      }
    }
    toks.forEach(k => { if (k.tag === 'FAC?') k.tag = null; });
    // person patterns without a label: 'KWAME A.', 'A. Mensah', 'MENSAH, AKOSUA'
    for (let i = 0; i < n; i++) {
      const k = toks[i], nx = toks[i + 1]; if (!nx) continue;
      if (k.tag || nx.tag && !(nx.tag === 'LABEL' && isInitial(nx.t))) continue;
      const a = k.t, b = nx.t, ac = a.replace(/[,.]$/, ''), bc = b.replace(/[,.]$/, '');
      const pair = (isCapWord(a) && isInitial(b) && /^[A-Z][a-zA-Z]{2,}/.test(a)) || (isInitial(a) && isCapWord(b) && bc.length >= 3) ||
                   (/,$/.test(a) && isCapWord(a) && isCapWord(b));
      if (pair && !inKeep(ac) && !(isCapWord(b) && !isInitial(b) && inKeep(bc)) && !isBrand(ac) && !isBrand(bc)) { k.tag = nx.tag = 'NAME'; k.strong = nx.strong = true; k.why = nx.why = 'person-pattern'; }
    }
    // two or more unknown capitalised words in a row: a name (not inside the scan itself, where text is annotation)
    for (let i = 0; i < n; ) {
      let j = i; while (j < n && !toks[j].tag && isAlpha(toks[j].t) && /^[A-Z]/.test(toks[j].t) && bare(toks[j].t).length >= 2 && hasVowel(toks[j].t) && !NAME_STOP.has(bare(toks[j].t))) j++;
      if (j - i >= 2) {
        const run = toks.slice(i, j), ls = run.map(k => bare(k.t).length), known = run.some(k => NAMES.has(bare(k.t)) && !KEEP.has(bare(k.t)));
        if ((strict && (Math.min(...ls) >= 3 || Math.max(...ls) >= 5)) || (known && Math.min(...ls) >= 3)) for (const k of run) { k.tag = 'NAME'; k.strong = true; k.why = 'capitalised-run'; }
      }
      i = Math.max(j, i + 1);
    }
    // anything still unknown. v10: NO blanket 'header band' redaction. Numbers, units, glyphs, settings and dictionary words stay;
    // only a lone word that is a known name, or (in the header / footer / margins) an unknown word that looks like a name, is covered.
    for (const k of toks) {
      if (k.tag) continue;
      const bt = bare(k.t);
      if (/^\d{1,5}$/.test(k.u)) { k.tag = 'MEAS'; k.why = 'number'; continue; }                  // depth ticks, settings, counters: never identifiers on their own
      if (bt.length <= 1) { k.tag = 'MEAS'; k.why = 'glyph'; continue; }
      if (bt.length >= 3 && bt.length <= 4 && /^[A-Z]+$/.test(bt) && !NAMES.has(bt) && KEEP_LONG.some(w => w.startsWith(bt) || w.endsWith(bt))) { k.tag = 'LABEL'; k.why = 'label-fragment'; continue; }   // 'NEY' from a half-read 'KIDNEY'
      if (isAlpha(k.t) && /^[A-Z]/.test(k.t)) {
        const nm = NAMES.has(bt) && !KEEP.has(bt);
        if (nm && bt.length >= 3) { k.tag = 'NAME'; k.strong = false; k.why = 'name-list'; continue; }
        if (zone === 'band' && bt.length >= 4 && hasVowel(bt) && !NAME_STOP.has(bt) && (k.w.conf == null || k.w.conf >= 75)) { k.tag = 'TEXT'; k.strong = false; k.why = 'unknown-word'; continue; }   // fail safe for names we don't know, overridable
      }
      k.tag = 'MEAS'; k.why = 'other';
    }
    // a name that continues with short words that are also settings in capitals ('Nguyen Thi Mai': THI is a harmonic-imaging setting).
    // Mixed-case 2-4 letter words right next to a name are part of it, unless a number follows them (a setting: 'Gain 52').
    const mixedShort = k => k && /^[A-Z][a-z]{1,3}$/.test(String(k.t).replace(/[,.;:]$/, '')) && (k.tag === 'LABEL' || (k.tag === 'MEAS' && !digits(k.u))) && !isBrand(k.t);
    const numberAfter = j => toks[j + 1] && (digits(toks[j + 1].u) > 0 || toks[j + 1].tag === 'MEAS' && !/[A-Za-z]{2}/.test(toks[j + 1].t));
    for (let rep = 0; rep < 3; rep++) for (let i = 0; i < n; i++) {
      if (toks[i].tag !== 'NAME' || !/^(name-list|capitalised-run|person-pattern|after-label|name-part)$/.test(toks[i].why)) continue;
      const r = toks[i + 1], l = toks[i - 1];
      if (r && isInitial(r.t) && r.tag !== 'NAME' && !numberAfter(i + 1) && !isBrand(r.t)) { r.tag = 'NAME'; r.strong = false; r.why = 'name-part'; r.role = toks[i].role; }   // a trailing middle initial ('Hughes, David J')
      if (mixedShort(r) && !numberAfter(i + 1)) { r.tag = 'NAME'; r.strong = false; r.why = 'name-part'; r.role = toks[i].role; }
      if (mixedShort(l) && !(toks[i - 2] && digits(toks[i - 1].u)) && !(i - 1 >= 0 && toks[i].t && numberBefore(i - 1))) { l.tag = 'NAME'; l.strong = false; l.why = 'name-part'; l.role = toks[i].role; }
    }
    function numberBefore(j) { return toks[j - 1] && /\d/.test(toks[j - 1].u); }
    // v12: 'Performed by:', 'Scanned by:', 'Referred by:' -- the verb belongs to the staff label, not to a name
    for (let i = 0; i + 1 < n; i++) if (/^(PERFORMED|PERF|SCANNED|REFERRED|REPORTED|EXAMINED)$/.test(bare(toks[i].t)) && toks[i + 1].tag === 'NAME' && toks[i + 1].role === 'staff') { toks[i].tag = 'NAME'; toks[i].strong = true; toks[i].why = 'label'; toks[i].role = 'staff'; }
    // v12: connector words between two parts of one name or clinic ('Window | to the | Womb') are covered too: ONE continuous box, nothing
    // stranded in the middle. When the joined words are not a labelled person, the whole phrase is a clinic name (category 'clinic').
    const NAMEISH = k => !!k && (k.tag === 'TEXT' || k.tag === 'NAME' || k.tag === 'FACILITY');
    const PERSONAL_WHY = /^(label|after-label|dicom-name|person-pattern|contact|long-number|name-initial)$/;
    for (let i = 0; i < n; i++) {
      if (!NAMEISH(toks[i])) continue;
      let j = i + 1;
      while (j < n && j - i <= 3 && !NAMEISH(toks[j]) && CONNECT.test(bare(toks[j].t) || toks[j].t)) j++;
      if (j === i + 1 || j >= n || !NAMEISH(toks[j])) continue;
      const bridge = toks.slice(i + 1, j), L0 = toks[i].w, R0 = toks[j].w, gap = R0.x - (L0.x + L0.w), lh = Math.max(L0.h, R0.h);
      if (gap > lh * (2 + 2.2 * bridge.length)) continue;                                      // not the same phrase
      let a = i, b = j; while (a > 0 && NAMEISH(toks[a - 1])) a--; while (b + 1 < n && NAMEISH(toks[b + 1])) b++;
      const run = toks.slice(a, b + 1), personal = run.some(k => k.tag !== 'FACILITY' && PERSONAL_WHY.test(k.why));
      const wordy = bridge.some(k => /[A-Za-z]/.test(k.t));
      if (!personal && wordy) for (const k of run) { if (k.tag !== 'FACILITY') { k.tag = 'FACILITY'; k.strong = true; k.why = 'clinic-phrase'; k.role = undefined; } }
      const src = toks[i];
      for (const k of bridge) { k.tag = src.tag; k.strong = true; k.why = 'connector'; k.role = src.role; }
      i = j - 1;
    }
    // v12: a single capital right before a header name ('V' of 'V. WILLIAMS' split off by OCR) is part of it, so no initial peeks out
    for (let i = 0; strict && i + 1 < n; i++) {
      const k = toks[i], nx = toks[i + 1];
      if (!/^[A-Z]\.?$/.test(k.t) || REDACT.has(k.tag) || !/^(NAME|TEXT)$/.test(nx.tag)) continue;
      if (nx.w.x - (k.w.x + k.w.w) > Math.max(k.w.h, nx.w.h) * 0.9) continue;
      k.tag = nx.tag; k.strong = nx.strong; k.why = 'name-initial'; k.role = nx.role;
    }
    // a bare punctuation glyph between two redacted tokens is redacted too, so the box is continuous (never a word or a readout)
    for (let i = 1; i + 1 < n; i++) if (!REDACT.has(toks[i].tag) && toks[i].tag === 'MEAS' && REDACT.has(toks[i-1].tag) && REDACT.has(toks[i+1].tag) && /^[,.\-\/'&:]+$/.test(toks[i].t)) { toks[i].tag = toks[i-1].tag; toks[i].strong = toks[i-1].strong; toks[i].role = toks[i-1].role; }
    return toks;
  }

  // ---------- spans: contiguous tokens with the same decision become one box ----------
  const PRIORITY = ['NAME', 'ID', 'DATE', 'PERSONAL', 'FACILITY', 'TIME', 'TEXT'];
  function spansOf(line, toks, zone) {
    const out = []; let cur = null;
    // v12: every covered box carries a category: 'clinic' (clinic / hospital / company name), 'sonographer' (staff: operator, sonographer,
    // referrer) or 'patient' (name, DOB, dates, IDs ...). A box never mixes categories, so each switch reveals exactly its own boxes.
    const catOf = k => !REDACT.has(k.tag) ? '' : k.tag === 'FACILITY' ? 'clinic' : (k.tag === 'NAME' && k.role === 'staff') ? 'sonographer' : 'patient';
    for (const k of toks) {
      const redact = REDACT.has(k.tag), cat = catOf(k);
      if (cur && cur.redact === redact && cur.cat === cat) { cur.toks.push(k); continue; }
      cur = {redact, cat, toks: [k]}; out.push(cur);
    }
    return out.map(sp => {
      const ws = sp.toks.map(k => k.w), x0 = Math.min(...ws.map(w => w.x)), y0 = Math.min(...ws.map(w => w.y));
      const x1 = Math.max(...ws.map(w => w.x + w.w)), y1 = Math.max(...ws.map(w => w.y + w.h));
      const tags = sp.toks.map(k => k.tag);
      const cls = sp.redact ? (PRIORITY.find(p => tags.includes(p)) || 'TEXT') : (tags.includes('LABEL') && !tags.some(t => t === 'MEAS' && /\d/.test(sp.toks[tags.indexOf(t)].u)) ? 'LABEL' : 'MEAS');
      return {x: x0, y: y0, w: x1 - x0, h: y1 - y0, text: sp.toks.map(k => k.t).join(' '), redact: sp.redact, strong: sp.redact ? sp.toks.some(k => k.strong) : false,
              cls, cat: sp.redact ? sp.cat : null, zone, conf: Math.round(Math.min(...ws.map(w => w.conf == null ? 100 : w.conf))), tags, whys: sp.toks.map(k => k.why), ws};
    });
  }

  // ctx: {W, H, inCone(rect) -> bool, band: fraction of the height treated as header (default .16), foot: footer fraction (.06),
  //       zoneFn(rect) -> 'band' | 'side' | 'sector' (optional override, used for videos where everything outside the scan is a possible banner)}
  function zoneOf(r, ctx) {
    if (ctx.zoneFn) return ctx.zoneFn(r);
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
    return bridgeSpans(spans);
  }
  // v12: the same bridge across phrases: OCR often splits 'Window   to the   Womb' into separate phrases at wide header spacing.
  // covered | connector words only | covered, on one row and close together -> one continuous clinic box, nothing stranded.
  function bridgeSpans(spans) {
    const nameish = s => s.redact && /^(TEXT|NAME|FACILITY)$/.test(s.cls);
    const connOnly = s => !s.redact && String(s.text).split(/\s+/).every(w => CONNECT.test(bare(w) || w));
    const sameRow = (a, b) => Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5 * Math.min(a.h, b.h);
    for (let changed = true; changed; ) {
      changed = false;
      for (const a of spans) {
        if (!nameish(a)) continue;
        const right = spans.filter(s => s !== a && sameRow(a, s) && s.x >= a.x + a.w - 2).sort((p, q) => p.x - q.x);
        let k = 0, prev = a; const mid = [];
        while (k < right.length && connOnly(right[k]) && mid.length < 3 && right[k].x - (prev.x + prev.w) < Math.max(prev.h, right[k].h) * 3) { mid.push(right[k]); prev = right[k]; k++; }
        const b = right[k];
        if (!mid.length || !b || !nameish(b) || b.x - (prev.x + prev.w) > Math.max(prev.h, b.h) * 3) continue;
        const all = [a, ...mid, b], personal = (a.cls === 'NAME' && a.strong && (a.whys || []).some(y => /label|person|dicom/.test(y))) || (b.cls === 'NAME' && b.strong && (b.whys || []).some(y => /label|person|dicom/.test(y)));
        const x0 = Math.min(...all.map(s => s.x)), y0 = Math.min(...all.map(s => s.y)), x1 = Math.max(...all.map(s => s.x + s.w)), y1 = Math.max(...all.map(s => s.y + s.h));
        const m = {...a, x: x0, y: y0, w: x1 - x0, h: y1 - y0, text: all.map(s => s.text).join(' '), redact: true, strong: true,
                   cls: personal ? a.cls : 'FACILITY', cat: personal ? a.cat : 'clinic', tags: all.flatMap(s => s.tags || []), whys: [...all.flatMap(s => s.whys || []), 'bridged'], ws: all.flatMap(s => s.ws || [])};
        for (const s of all) spans.splice(spans.indexOf(s), 1);
        spans.push(m); changed = true; break;
      }
    }
    return spans;
  }
  // quick string-level helper for tests: classify('Name: MENSAH, AKOSUA', 'band') -> [{text, redact, cls}]
  function classifyText(text, zone) {
    let x = 0; const words = String(text).split(/\s+/).filter(Boolean).map(t => { const w = {text: t, x, y: 0, w: t.length * 10, h: 14, conf: 95}; x += t.length * 10 + 6; return w; });
    const line = {x: 0, y: 0, w: x, h: 14, words};
    return spansOf(line, tagLine(line, zone || 'sector'), zone || 'sector').map(s => ({text: s.text, redact: s.redact, cls: s.cls, strong: s.strong, cat: s.cat}));
  }
  root.ScanClassifier = {classify, classifyText, groupLines, zoneOf, inKeep, isFacility, KEEP, NAMES, isBrand};
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
if (typeof module !== 'undefined' && module.exports) module.exports = (typeof self !== 'undefined' ? self : globalThis).ScanClassifier;
