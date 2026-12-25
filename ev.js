/* JustRemoveNames: anonymous, cookie-free first-party usage counts.
   Sends only an event name and the page path to our own share.justremovenames.com/api/ev. No cookies, no storage, no IDs,
   no filenames, no file contents. Honours Do Not Track / Global Privacy Control. */
(function () {
  var ENDPOINT = 'https://share.justremovenames.com/api/ev';
  var OK = {pv: 1, upload: 1, clean: 1, download: 1, link_paste: 1, alltext_on: 1, gate_prompt: 1, gate_sent: 1, gate_verified: 1, cert_export: 1, case_sheet: 1};
  var n = navigator, off = n.doNotTrack === '1' || window.doNotTrack === '1' || n.globalPrivacyControl === true;
  var host = (location && location.hostname) || '';
  var isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || location.protocol === 'file:';
  function jrnEv(e) {
    try {
      if (off || isLocal || !OK[e]) return;
      var body = JSON.stringify({e: e, p: location.pathname});
      if (n.sendBeacon && n.sendBeacon(ENDPOINT, new Blob([body], {type: 'text/plain;charset=UTF-8'}))) return;
      fetch(ENDPOINT, {method: 'POST', body: body, keepalive: true, credentials: 'omit', mode: 'cors', headers: {'Content-Type': 'text/plain;charset=UTF-8'}}).catch(function () {});
    } catch (x) {}
  }
  window.jrnEv = jrnEv;
  jrnEv('pv');
})();
