/* JustRemoveNames v23: Google Drive and general web links pasted into the composer.
   Any http:// or https:// link pasted into the composer is read when send is pressed:
   - Google Drive folder/file links use /drive/list and /drive/file on the share Worker (or the Drive API if apiKey is set).
   - Any other web link (direct image URL, scan portal like Window to the Womb, or any webpage containing images) uses /link/list and /link/file
     on the share Worker pass-through, which fetches the images and streams them straight back to this browser without storing or logging anything.
   Downloaded files are handed to the chat as File objects exactly like picked or dropped files. */
(() => {
'use strict';

// ======================= v23 config =======================
const JRN_DRIVE = {
  // Optional Google API key. Empty = use the share Worker pass-through.
  apiKey: '',
  listProxy: 'https://share.justremovenames.com/drive/list',
  fileProxy: 'https://share.justremovenames.com/drive/file',
  linkListProxy: 'https://share.justremovenames.com/link/list',
  linkFileProxy: 'https://share.justremovenames.com/link/file',
  maxFiles: 150,                 // most scans taken from one link
  maxFileBytes: 1024 * 1024 * 1024,   // a single file bigger than this is skipped
  maxTotalBytes: 2 * 1024 * 1024 * 1024,
  maxDepth: 3,                   // subfolders inside a linked Drive folder are included, this many levels down
  parallel: 4,                   // downloads at the same time
};
window.JRN_DRIVE = JRN_DRIVE;
// ==========================================================

const ID = '[A-Za-z0-9_-]{10,}';
const ANY_LINK_RE = /(?:https?:\/\/|www\.)[^\s<>"'\u2018\u2019\u201c\u201d]+/gi;
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';

class DriveError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const MSG = {
  private: "I couldn't open that Google Drive link. It may be private or deleted. In Google Drive, set sharing to \"Anyone with the link\", or download the scans and add them with +.",
  empty: "I couldn't find any images on that link. You can download the scans and add them with +.",
  emptyDrive: "That Google Drive folder has no scans I can open. I can use images (JPG, PNG, HEIC…), videos (MP4, MOV…) and DICOM files.",
  notdrive: "That doesn't look like a web link. Paste a link to a page, scan portal, or Google Drive folder, or add scans with +.",
  unsupported: "That file isn't a scan I can open. I can use images, videos and DICOM files.",
  nokey: "Pasted links aren't switched on yet on this site. Please download the scans and add them with +.",
  toomany: n => 'That link has more than ' + JRN_DRIVE.maxFiles + ' scans. Please add up to ' + JRN_DRIVE.maxFiles + ' at a time with +.',
  network: "I couldn't reach that link. Please check the URL and your connection, then try again.",
  blocked: "That site requires a login or blocked automatic download. Please download the scans and add them with +.",
  notfound: "I couldn't find anything at that link. Please check that the link is valid and hasn't expired.",
  archived: "Those scan files are in long-term storage and can't be downloaded automatically. Please request them from your clinic.",
  toolarge: "Those files are too large to open together in the browser. Please send fewer at a time.",
};

// ---------- find Drive or general web links in the composer text ----------
function parseDriveUrl(u) {
  if (!/(^|\.)(drive|docs)\.google\.com$/i.test(u.hostname)) return null;
  const rk = u.searchParams.get('resourcekey') || '';
  let m = u.pathname.match(new RegExp('/folders/(' + ID + ')'));
  if (m) return {source: 'drive', kind: 'folder', id: m[1], rk};
  if (/folderview/i.test(u.pathname) && u.searchParams.get('id')) return {source: 'drive', kind: 'folder', id: u.searchParams.get('id'), rk};
  m = u.pathname.match(new RegExp('/file/(?:u/\d+/)?d/(' + ID + ')'));
  if (m) return {source: 'drive', kind: 'file', id: m[1], rk};
  const q = u.searchParams.get('id');
  if (q && new RegExp('^' + ID + '$').test(q) && /^\/(open|uc|thumbnail|download)/.test(u.pathname)) return {source: 'drive', kind: 'unknown', id: q, rk};
  return {source: 'drive', kind: 'bad', id: '', rk};
}
function parseAnyLink(raw) {
  const cleaned = String(raw || '').trim().replace(/[).,;!?]+$/, '');
  let u;
  try { u = new URL(/^https?:/i.test(cleaned) ? cleaned : 'https://' + cleaned); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (!u.hostname || !u.hostname.includes('.')) return null;
  const drv = parseDriveUrl(u);
  if (drv) return drv;
  return {source: 'web', kind: 'web', url: u.href};
}
function findLinks(text) {
  const out = [], seen = new Set(); let m; ANY_LINK_RE.lastIndex = 0;
  while ((m = ANY_LINK_RE.exec(text))) {
    const l = parseAnyLink(m[0]);
    if (!l) continue;
    const key = l.source === 'drive' ? ('d:' + l.kind + ':' + l.id) : ('w:' + l.url);
    if (!seen.has(key)) { seen.add(key); out.push(l); }
  }
  return out;
}
const looksLikeLink = text => /https?:\/\/|www\.|\.[a-z]{2,}(?:\/|$)/i.test(text);

// ---------- what can be opened ----------
const EXT_OK = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif|tiff?|mp4|m4v|mov|webm|dcm|dicom|zip)$/i;
function supported(f) {
  const t = (f.mimeType || '').toLowerCase(), n = f.name || '';
  if (/^application\/vnd\.google-apps\./.test(t)) return false;          // Docs, Sheets, Slides…
  if (/^(image|video)\//.test(t) || t === 'application/dicom' || t === 'application/zip' || t === 'application/x-zip-compressed') return true;
  if (EXT_OK.test(n)) return true;
  if ((t === 'application/octet-stream' || t === '' || t === 'binary/octet-stream') && !/\.[a-z0-9]{1,5}$/i.test(n)) return true;   // DICOM exports often have no extension
  return false;
}
const isDicomName = n => /\.(dcm|dicom)$/i.test(n || '');

// ---------- listing: Google Drive API v3 directly (needs the key) ----------
const API = 'https://www.googleapis.com/drive/v3/files';
async function apiGet(url) {
  let r;
  try { r = await fetch(url, {credentials: 'omit', referrerPolicy: 'strict-origin-when-cross-origin'}); } catch { throw new DriveError('network', MSG.network); }
  if (r.ok) return r.json();
  let reason = ''; try { const j = await r.json(); reason = (j.error && (j.error.status || '') + ' ' + ((j.error.errors || [])[0] || {}).reason) || ''; } catch {}
  if (r.status === 404 || r.status === 403 && !/API_KEY|accessNotConfigured|keyInvalid/i.test(reason)) throw new DriveError('private', MSG.private);
  if (/API_KEY|keyInvalid|accessNotConfigured|PERMISSION/i.test(reason) || r.status === 400) throw new DriveError('nokey', MSG.nokey);
  throw new DriveError('network', MSG.network);
}
async function apiMeta(id, rk) {
  const u = new URL(API + '/' + encodeURIComponent(id));
  u.searchParams.set('fields', 'id,name,mimeType,size,shortcutDetails'); u.searchParams.set('supportsAllDrives', 'true'); u.searchParams.set('key', JRN_DRIVE.apiKey);
  if (rk) u.searchParams.set('resourceKey', id + '/' + rk);
  return apiGet(u);
}
async function apiChildren(id, rk) {
  const out = []; let tok = '';
  do {
    const u = new URL(API);
    u.searchParams.set('q', "'" + id.replace(/'/g, "\\'") + "' in parents and trashed = false");
    u.searchParams.set('fields', 'nextPageToken,files(id,name,mimeType,size,shortcutDetails)');
    u.searchParams.set('pageSize', '1000'); u.searchParams.set('orderBy', 'name_natural'); u.searchParams.set('supportsAllDrives', 'true'); u.searchParams.set('includeItemsFromAllDrives', 'true');
    u.searchParams.set('key', JRN_DRIVE.apiKey);
    if (rk) u.searchParams.set('resourceKey', id + '/' + rk);
    if (tok) u.searchParams.set('pageToken', tok);
    const j = await apiGet(u); out.push(...(j.files || [])); tok = j.nextPageToken || '';
  } while (tok);
  return out;
}

// ---------- listing: pass-through on the share service (Google Drive) ----------
async function proxyList(kind, id, rk) {
  const u = new URL(JRN_DRIVE.listProxy); u.searchParams.set('id', id); if (kind !== 'unknown') u.searchParams.set('kind', kind); if (rk) u.searchParams.set('rk', rk);
  let r;
  try { r = await fetch(u, {credentials: 'omit', cache: 'no-store'}); } catch { throw new DriveError('network', MSG.network); }
  let j = null; try { j = await r.json(); } catch {}
  if (r.status === 404 && (!j || !j.error)) throw new DriveError('nokey', MSG.nokey);      // the pass-through isn't deployed
  if (!j) throw new DriveError('network', MSG.network);
  if (j.error === 'private' || j.error === 'notfound') throw new DriveError('private', MSG.private);
  if (j.error) throw new DriveError('network', MSG.network);
  return j;
}

// ---------- listing: pass-through on the share service (general web links) ----------
async function proxyLinkList(pageUrl) {
  if (!JRN_DRIVE.linkListProxy) throw new DriveError('nokey', MSG.nokey);
  const u = new URL(JRN_DRIVE.linkListProxy);
  u.searchParams.set('url', pageUrl);
  let r;
  try { r = await fetch(u, {credentials: 'omit', cache: 'no-store'}); } catch { throw new DriveError('network', MSG.network); }
  let j = null; try { j = await r.json(); } catch {}
  if (r.status === 404 && (!j || !j.error)) throw new DriveError('nokey', MSG.nokey);
  if (!j) throw new DriveError('network', MSG.network);
  if (j.error === 'blocked') throw new DriveError('blocked', MSG.blocked);
  if (j.error === 'notfound') throw new DriveError('notfound', MSG.notfound);
  if (j.error === 'archived') throw new DriveError('archived', MSG.archived);
  if (j.error === 'noimages') throw new DriveError('empty', MSG.empty);
  if (j.error === 'badurl') throw new DriveError('notdrive', MSG.notdrive);
  if (j.error) throw new DriveError('network', MSG.network);
  return j;   // {kind:'page'|'file', title, url, referer, files:[{url,name,mimeType,size?}]}
}

// ---------- collect the scans a link points to ----------
async function collect(link, acc, depth, prog) {
  if (link.source === 'web') {
    const j = await proxyLinkList(link.url);
    const ref = j.referer || j.url || link.url;
    for (const f of j.files || []) {
      if (acc.files.some(x => x.source === 'web' && x.url === f.url)) continue;
      acc.files.push({source: 'web', url: f.url, referer: ref, name: f.name, mimeType: f.mimeType || '', size: f.size});
      if (acc.files.length > JRN_DRIVE.maxFiles) throw new DriveError('toomany', MSG.toomany());
    }
    prog.listed(acc.files.length);
    return;
  }
  const useApi = !!JRN_DRIVE.apiKey;
  if (link.kind === 'file' || link.kind === 'unknown') {
    let f;
    if (useApi) f = await apiMeta(link.id, link.rk);
    else { const j = await proxyList(link.kind, link.id, link.rk); if (j.kind === 'folder') return collectFolder(link, j, acc, depth, prog, useApi); f = j.file; }
    if (f.mimeType === FOLDER_MIME) return collectFolder({...link, kind: 'folder'}, null, acc, depth, prog, useApi);
    if (f.mimeType === SHORTCUT_MIME && f.shortcutDetails) return collect({source: 'drive', kind: f.shortcutDetails.targetMimeType === FOLDER_MIME ? 'folder' : 'file', id: f.shortcutDetails.targetId, rk: ''}, acc, depth, prog);
    if (!supported(f)) { if (link.kind === 'file' && !acc.files.length) throw new DriveError('unsupported', MSG.unsupported); acc.skipped++; return; }
    acc.files.push({source: 'drive', ...f, rk: link.rk}); return;
  }
  return collectFolder(link, null, acc, depth, prog, useApi);
}
async function collectFolder(link, pre, acc, depth, prog, useApi) {
  let kids;
  if (pre) kids = pre.files;
  else if (useApi) kids = await apiChildren(link.id, link.rk);
  else kids = (await proxyList('folder', link.id, link.rk)).files;
  for (const k of kids || []) {
    if (k.mimeType === FOLDER_MIME || k.folder) { if (depth < JRN_DRIVE.maxDepth) await collectFolder({source: 'drive', kind: 'folder', id: k.id, rk: ''}, null, acc, depth + 1, prog, useApi); continue; }
    if (k.mimeType === SHORTCUT_MIME && k.shortcutDetails && k.shortcutDetails.targetMimeType !== FOLDER_MIME) { k.id = k.shortcutDetails.targetId; k.mimeType = k.shortcutDetails.targetMimeType; }
    if (!supported(k)) { acc.skipped++; continue; }
    if (acc.files.some(x => x.id && x.id === k.id)) continue;
    acc.files.push({source: 'drive', ...k});
    if (acc.files.length > JRN_DRIVE.maxFiles) throw new DriveError('toomany', MSG.toomany());
  }
  prog.listed(acc.files.length);
}

// ---------- download one file ----------
function sniff(b) {   // type from the first bytes, for files labelled as generic binary
  const s = (i, n) => String.fromCharCode(...b.subarray(i, i + n));
  if (b[0] === 0xFF && b[1] === 0xD8) return ['image/jpeg', 'jpg'];
  if (b[0] === 0x89 && s(1, 3) === 'PNG') return ['image/png', 'png'];
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return ['image/webp', 'webp'];
  if (s(0, 3) === 'GIF') return ['image/gif', 'gif'];
  if (b[0] === 0x42 && b[1] === 0x4D) return ['image/bmp', 'bmp'];
  if (s(4, 4) === 'ftyp') return /avif/.test(s(8, 4)) ? ['image/avif', 'avif'] : (/qt/.test(s(8, 4)) ? ['video/quicktime', 'mov'] : ['video/mp4', 'mp4']);
  if (s(0, 4) === '\x1aE\xdf\xa3') return ['video/webm', 'webm'];
  if (s(128, 4) === 'DICM') return ['application/dicom', 'dcm'];
  if (s(0, 2) === 'PK') return ['application/zip', 'zip'];
  if (s(0, 4) === 'II*\0' || s(0, 4) === 'MM\0*') return ['image/tiff', 'tif'];
  return null;
}
async function download(f, onBytes) {
  let u;
  if (f.source === 'web') {
    if (!JRN_DRIVE.linkFileProxy) throw new DriveError('nokey', MSG.nokey);
    u = new URL(JRN_DRIVE.linkFileProxy);
    u.searchParams.set('url', f.url);
    if (f.referer) u.searchParams.set('ref', f.referer);
  } else if (JRN_DRIVE.apiKey) {   // Drive API v3 media download, straight from Google to this browser
    u = new URL(API + '/' + encodeURIComponent(f.id)); u.searchParams.set('alt', 'media'); u.searchParams.set('supportsAllDrives', 'true'); u.searchParams.set('key', JRN_DRIVE.apiKey);
    if (f.rk) u.searchParams.set('resourceKey', f.id + '/' + f.rk);
  } else {                 // no key: the pass-through on the share service streams the public file back (stores and logs nothing)
    if (!JRN_DRIVE.fileProxy) throw new DriveError('nokey', MSG.nokey);
    u = new URL(JRN_DRIVE.fileProxy); u.searchParams.set('id', f.id); if (f.rk) u.searchParams.set('rk', f.rk);
  }
  let r;
  try { r = await fetch(u, {credentials: 'omit'}); } catch { throw new DriveError('network', MSG.network); }
  if (r.status === 403 || r.status === 404 || r.status === 401) throw new DriveError(f.source === 'web' ? 'blocked' : 'private', f.source === 'web' ? MSG.blocked : MSG.private);
  if (!r.ok) throw new DriveError('network', MSG.network);
  const ct = (r.headers.get('Content-Type') || '').toLowerCase();
  const blob = await r.blob(); onBytes && onBytes(blob.size);
  if (/text\/html/.test(ct) || /text\/html/.test(blob.type)) {   // a sign-in or warning page instead of the file
    throw new DriveError(f.source === 'web' ? 'blocked' : 'private', f.source === 'web' ? MSG.blocked : MSG.private);
  }
  let name = f.name || 'scan', type = (f.mimeType || blob.type || '').toLowerCase();
  const head = new Uint8Array(await blob.slice(0, 140).arrayBuffer()), sn = sniff(head);
  if (sn && (!/^(image|video)\//.test(type) || type === 'application/octet-stream')) type = sn[0];
  if (sn && sn[1] === 'dcm' && !isDicomName(name)) type = 'application/dicom';
  if (/\.dcm$|\.dicom$/i.test(name)) type = 'application/dicom';
  if (!/\.[a-z0-9]{1,5}$/i.test(name) && sn) name += '.' + sn[1];
  if (type === 'application/octet-stream' || type === 'binary/octet-stream') type = '';
  return new File([blob], name, {type, lastModified: Date.now()});
}

// ---------- main: links -> File objects ----------
async function fetchLinks(links, prog) {
  const acc = {files: [], skipped: 0};
  const onlyDrive = links.every(l => l.source === 'drive');
  prog.listing();
  for (const l of links) { if (l.kind === 'bad') throw new DriveError('notdrive', MSG.notdrive); await collect(l, acc, 0, prog); }
  if (!acc.files.length) throw new DriveError('empty', onlyDrive ? MSG.emptyDrive : MSG.empty);
  const known = acc.files.reduce((s, f) => s + (+f.size || 0), 0);
  if (known > JRN_DRIVE.maxTotalBytes) throw new DriveError('toolarge', MSG.toolarge);
  const files = new Array(acc.files.length), failed = []; let next = 0, done = 0;
  prog.downloading(0, acc.files.length);
  async function worker() {
    for (;;) {
      const i = next++; if (i >= acc.files.length) return;
      const f = acc.files[i];
      try {
        if (+f.size > JRN_DRIVE.maxFileBytes) throw new Error('too big');
        files[i] = await download(f);
      } catch (e) { failed.push({name: f.name, why: e && e.code || 'error'}); }
      done++; prog.downloading(done, acc.files.length);
    }
  }
  await Promise.all(Array.from({length: Math.min(JRN_DRIVE.parallel, acc.files.length)}, worker));
  const ok = files.filter(Boolean);
  if (!ok.length) {
    const why = failed.some(x => x.why === 'private') ? 'private' : (failed.some(x => x.why === 'blocked') ? 'blocked' : 'network');
    throw new DriveError(why, MSG[why] || MSG.network);
  }
  return {files: ok, failed, skipped: acc.skipped, listed: acc.files.length};
}

window.JRNDrive = {findLinks, looksLikeLink, fetchLinks, MSG, DriveError, config: JRN_DRIVE};
})();
