/* JustRemoveNames: anonymous, cookie-free first-party usage counts + UTM campaign attribution.
   Sends only an event name, page path, and optional sanitized UTM campaign tags to share.justremovenames.com/api/ev.
   No cookies, no cross-site IDs, no filenames, no file contents. Honours Do Not Track / Global Privacy Control. */
(function () {
  var ENDPOINT = 'https://share.justremovenames.com/api/ev';
  var OK = {pv: 1, upload: 1, clean: 1, download: 1, link_paste: 1, alltext_on: 1, gate_prompt: 1, gate_sent: 1, gate_verified: 1, cert_export: 1, case_sheet: 1, pricing_view: 1, tier_click: 1, checkout_start: 1};
  var n = navigator, off = n.doNotTrack === '1' || window.doNotTrack === '1' || n.globalPrivacyControl === true;
  var host = (location && location.hostname) || '';
  var isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || location.protocol === 'file:';
  var UTM_RE = /^[a-z0-9._-]{1,40}$/;
  function cleanUtm(v) { var s = String(v || '').trim().toLowerCase(); return UTM_RE.test(s) ? s : ''; }
  function getUtm() {
    var out = {};
    try {
      var sp = new URLSearchParams(location.search || '');
      var us = cleanUtm(sp.get('utm_source')), um = cleanUtm(sp.get('utm_medium')), uc = cleanUtm(sp.get('utm_campaign'));
      if (us) {
        out = {us: us, um: um, uc: uc};
        try { sessionStorage.setItem('jrn_utm', JSON.stringify(out)); } catch (e) {}
        return out;
      }
      var saved = sessionStorage.getItem('jrn_utm');
      if (saved) { var p = JSON.parse(saved); if (p && p.us) return {us: cleanUtm(p.us), um: cleanUtm(p.um), uc: cleanUtm(p.uc)}; }
    } catch (e) {}
    return out;
  }
  var utm = getUtm();
  function jrnEv(e) {
    try {
      if (off || isLocal || !OK[e]) return;
      var payload = {e: e, p: location.pathname};
      if (utm.us) { payload.us = utm.us; if (utm.um) payload.um = utm.um; if (utm.uc) payload.uc = utm.uc; }
      var body = JSON.stringify(payload);
      if (n.sendBeacon && n.sendBeacon(ENDPOINT, new Blob([body], {type: 'text/plain;charset=UTF-8'}))) return;
      fetch(ENDPOINT, {method: 'POST', body: body, keepalive: true, credentials: 'omit', mode: 'cors', headers: {'Content-Type': 'text/plain;charset=UTF-8'}}).catch(function () {});
    } catch (x) {}
  }
  window.jrnEv = jrnEv;
  jrnEv('pv');
  if (/^\/pricing\/?$/i.test(location.pathname || '')) jrnEv('pricing_view');
})();
