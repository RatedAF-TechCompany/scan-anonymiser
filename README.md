# Scan Anonymiser

A standalone, browser-only tool for blacking out patient details on scan images and scan videos before posting them.

- App: `app/index.html` with `classifier.js`, `pixel-core.js`, `pixel-worker.js` and `app/vendor/`. The vendor folder holds tesseract.js 5.1.1 (with its worker, the LSTM wasm core and the eng traineddata), dicom-parser, heic2any, the Inter font and mp4-muxer 5.2.2. It works offline once it's served, and it makes no requests to any CDN.
- The privacy lock is a Content-Security-Policy meta tag: the page can only connect to its own origin. The tests recorded zero external requests.
- Videos (v6): MP4, MOV, WebM and multi-frame DICOM cine loops up to 2:00 long. The output is a new H.264 MP4 that fits within 1280×720, is at most 30 fps and runs at about 1.2 Mbps. It has no audio track, no source metadata and a random name such as `scan-3fa91c.mp4`. Encoding uses WebCodecs plus mp4-muxer. Browsers without WebCodecs fall back to MediaRecorder, which works in real time and may produce WebM.
- Text classifier (v10, `classifier.js`): precision-first. Only identifiers are boxed: patient, referrer and operator names, DOB, scan dates and times, patient IDs / MRN / NHS / accession numbers and codes, and clinic or hospital names. Measurements and units, gestational age (12w3d, 20+3), machine settings, probe codes, manufacturer and model names, and anatomy / orientation / pathology labels are never covered. There are no blanket bands by default (the Cover bands sliders start at 0 and stay available for manual use). Text-like marks that OCR could not read are re-read on their own, covered by default only in the header / footer strip, and listed as 'N to check' (switched off) elsewhere. Images, video and DICOM share the classifier. Rebuild with `python3 build-notes/patch_v7_html.py && python3 build-notes/make_sw.py`; the v10 changes to the page live in `build-notes/patch_v10_algo.py`.
- Serve it locally with `cd app && python3 -m http.server 8000`, then open http://localhost:8000. Opening it straight from file:// breaks the OCR worker.
- Tests (run in `.venv`):
  - `python test/make_test_scans.py`, then `python test/run_test.py`, for images.
  - `node test/test_classifier.js` for the classifier rules.
  - `python test/make_test_video.py`, then `python test/run_video_test.py`, for video. This needs ffmpeg and the tesseract CLI.
- Hosting: any static host works (GitHub Pages, Netlify, Cloudflare Pages). Upload the `app/` folder as the site root.
