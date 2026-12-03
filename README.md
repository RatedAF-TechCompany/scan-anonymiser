# Scan Anonymiser

A standalone, browser-only tool for blacking out patient details on scan images before posting them.

- App: `app/index.html` plus `app/vendor/` (tesseract.js 5.1.1 with worker, LSTM wasm core and eng traineddata, dicom-parser, JSZip, heic2any). It works offline once it's served, and it makes no requests to any CDN.
- The privacy lock is a Content-Security-Policy meta tag: the page can only connect to its own origin. The tests recorded zero external requests.
- Serve it locally with `cd app && python3 -m http.server 8000`, then open http://localhost:8000. Opening it straight from file:// breaks the OCR worker.
- Tests: `python test/make_test_scans.py`, then `python test/run_test.py` (in `.venv`). The results go to `test/report.json` and the screenshots to `shots/`.
- Hosting: any static host works (GitHub Pages, Netlify, Cloudflare Pages). Upload the `app/` folder as the site root.
