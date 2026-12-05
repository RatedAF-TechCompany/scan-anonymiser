/* Scan Anonymiser pixel worker: heavy image work off the main thread. Same-origin only, no network. */
'use strict';
importScripts('pixel-core.js');
self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.op === 'analyse') {
      const oc = new OffscreenCanvas(m.w, m.h), x = oc.getContext('2d', {willReadFrequently: true});
      x.drawImage(m.bitmap, 0, 0, m.w, m.h); m.bitmap.close();
      const res = PixelCore.analyse(x.getImageData(0, 0, m.w, m.h).data, m.w, m.h, m.S, m.opts);
      self.postMessage({id: m.id, ok: true, res}, [res.cone.mask.buffer]);
    } else if (m.op === 'prep') {
      const oc = new OffscreenCanvas(m.w, m.h), x = oc.getContext('2d', {willReadFrequently: true});
      x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
      x.drawImage(m.bitmap, 0, 0, m.w, m.h); m.bitmap.close();
      const id = x.getImageData(0, 0, m.w, m.h); PixelCore.thresholdForOcr(id.data, m.mode, m.T, m.w, m.h); x.putImageData(id, 0, 0);
      self.postMessage({id: m.id, ok: true, res: {blob: await oc.convertToBlob({type: 'image/png'})}});
    } else if (m.op === 'encode') {
      // fresh JPEG from pixels only: no EXIF, XMP, ICC or any source metadata can survive
      const oc = new OffscreenCanvas(m.bitmap.width, m.bitmap.height), x = oc.getContext('2d');
      x.drawImage(m.bitmap, 0, 0); m.bitmap.close();
      self.postMessage({id: m.id, ok: true, res: {blob: await oc.convertToBlob({type: 'image/jpeg', quality: m.quality})}});
    }
  } catch (err) { self.postMessage({id: m.id, ok: false, error: String(err && err.message || err)}); }
};
