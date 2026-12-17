/* JustRemoveNames v21: Google Drive links pasted into the composer.
   A Drive folder link (or a single Drive file link) pasted into the composer is read when send is pressed: the files in it are listed, downloaded
   straight from Google into this browser as File objects, and handed to the chat exactly like picked or dropped files (window.JRNChat.addFiles).
   Listing: with JRN_DRIVE.apiKey set, the browser asks the Google Drive API v3 itself (files.list / files.get), so nothing passes through us.
   Without a key, the list of names comes from the small pass-through on the share service (JRN_DRIVE.listProxy), which keeps and logs nothing.
   With a key the files are downloaded by the browser directly from Google. Without a key they are streamed through the share service pass-through.
   Nothing is uploaded. */
(() => {
'use strict';

// ======================= v21 config: the one place to set the Google API key =======================
const JRN_DRIVE = {
  // Google API key, restricted to the Google Drive API and to the websites https://justremovenames.com/* and https://www.justremovenames.com/*.
  // Empty = no key yet: folder listings then use listProxy below.
  apiKey: '',
  // Pass-through listing on the share Worker (only used while apiKey is empty). '' turns it off.
  listProxy: 'https://share.justremovenames.com/drive/list',
  fileProxy: 'https://share.justremovenames.com/drive/file',
  maxFiles: 150,                 // most scans taken from one link
  maxFileBytes: 1024 * 1024 * 1024,   // a single file bigger than this is skipped
  maxTotalBytes: 2 * 1024 * 1024 * 1024,
  maxDepth: 3,                   // subfolders inside a linked folder are included, this many levels down
  parallel: 3,                   // downloads at the same time
};
window.JRN_DRIVE = JRN_DRIVE;
// ==================================================================================================

const ID = '[A-Za-z0-9_-]{10,}';
const LINK_RE = new RegExp('(?:https?:\\/\\/)?(?:www\\.)?(?:drive|docs)\\.google\\.com\\/[^\\s<>"\']+', 'gi');
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';

class DriveError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const MSG = {
  private: "I couldn't open that Google Drive link. It may be private or deleted. In Google Drive, set sharing to \"Anyone with the link\", or download the scans and add them with +.",
  empty: "That Google Drive folder has no scans I can open. I can use images (JPG, PNG, HEIC…), videos (MP4, MOV…) and DICOM files.",
  notdrive: "That doesn't look like a Google Drive link. Paste a Google Drive folder or file link, or add scans with +.",
  unsupported: "That Google Drive file isn't a scan I can open. I can use images, videos and DICOM files.",
  nokey: "Google Drive links aren't switched on yet on this site. Please download the scans and add them with +.",
  toomany: n => 'That Google Drive folder has more than ' + JRN_DRIVE.maxFiles + ' scans. Please split it into smaller folders, or add up to ' + JRN_DRIVE.maxFiles + ' at a time with +.',
  network: "I couldn't reach Google Drive. Please check your connection and try again.",
  toolarge: "Those Google Drive files are too large to open together in the browser. Please send fewer at a time.",
};

// ---------- find Drive links in the composer text ----------
function parseLink(raw) {
  let u; try { u = new URL(/^https?:/i.test(raw) ? raw : 'https://' + raw); } catch { return null; }
  if (!/(^|\.)(drive|docs)\.google\.com$/i.test(u.hostname)) return null;
  const rk = u.searchParams.get('resourcekey') || '';
  let m = u.pathname.match(new RegExp('/folders/(' + ID + ')'));
  if (m) return {kind: 'folder', id: m[1], rk};
  if (/folderview/i.test(u.pathname) && u.searchParams.get('id')) return {kind: 'folder', id: u.searchParams.get('id'), rk};
  m = u.pathname.match(new RegExp('/file/(?:u/\\d+/)?d/(' + ID + ')'));
  if (m) return {kind: 'file', id: m[1], rk};
  const q = u.searchParams.get('id');
  if (q && new RegExp('^' + ID + '$').test(q) && /^\/(open|uc|thumbnail|download)/.test(u.pathname)) return {kind: 'unknown', id: q, rk};
  return {kind: 'bad', id: '', rk};
}
function findLinks(text) {
  const out = [], seen = new Set(); let m; LINK_RE.lastIndex = 0;
  while ((m = LINK_RE.exec(text))) { const l = parseLink(m[0].replace(/[).,;]+$/, '')); if (l && !seen.has(l.kind + l.id)) { seen.add(l.kind + l.id); out.push(l); } }
  return out;
}
const looksLikeLink = text => /https?:\/\/|www\.|\.com\b|\.google\./i.test(text);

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

// ---------- listing: pass-through on the share service (no key needed) ----------
async function proxyList(kind, id, rk) {
  const u = new URL(JRN_DRIVE.listProxy); u.searchParams.set('id', id); if (kind !== 'unknown') u.searchParams.set('kind', kind); if (rk) u.searchParams.set('rk', rk);
  let r;
  try { r = await fetch(u, {credentials: 'omit', cache: 'no-store'}); } catch { throw new DriveError('network', MSG.network); }
  let j = null; try { j = await r.json(); } catch {}
  if (r.status === 404 && (!j || !j.error)) throw new DriveError('nokey', MSG.nokey);      // the pass-through isn't deployed
  if (!j) throw new DriveError('network', MSG.network);
  if (j.error === 'private' || j.error === 'notfound') throw new DriveError('private', MSG.private);
  if (j.error) throw new DriveError('network', MSG.network);
  return j;   // {kind:'folder', name, files:[{id,name,mimeType,folder}]} or {kind:'file', file:{id,name,mimeType,size}}
}

// ---------- collect the scans a link points to ----------
async function collect(link, acc, depth, prog) {
  const useApi = !!JRN_DRIVE.apiKey;
  if (link.kind === 'file' || link.kind === 'unknown') {
    let f;
    if (useApi) f = await apiMeta(link.id, link.rk);
    else { const j = await proxyList(link.kind, link.id, link.rk); if (j.kind === 'folder') return collectFolder(link, j, acc, depth, prog, useApi); f = j.file; }
    if (f.mimeType === FOLDER_MIME) return collectFolder({...link, kind: 'folder'}, null, acc, depth, prog, useApi);
    if (f.mimeType === SHORTCUT_MIME && f.shortcutDetails) return collect({kind: f.shortcutDetails.targetMimeType === FOLDER_MIME ? 'folder' : 'file', id: f.shortcutDetails.targetId, rk: ''}, acc, depth, prog);
    if (!supported(f)) { if (link.kind === 'file' && !acc.length) throw new DriveError('unsupported', MSG.unsupported); acc.skipped++; return; }
    acc.files.push({...f, rk: link.rk}); return;
  }
  return collectFolder(link, null, acc, depth, prog, useApi);
}
async function collectFolder(link, pre, acc, depth, prog, useApi) {
  let kids;
  if (pre) kids = pre.files;
  else if (useApi) kids = await apiChildren(link.id, link.rk);
  else kids = (await proxyList('folder', link.id, link.rk)).files;
  for (const k of kids || []) {
    if (k.mimeType === FOLDER_MIME || k.folder) { if (depth < JRN_DRIVE.maxDepth) await collectFolder({kind: 'folder', id: k.id, rk: ''}, null, acc, depth + 1, prog, useApi); continue; }
    if (k.mimeType === SHORTCUT_MIME && k.shortcutDetails && k.shortcutDetails.targetMimeType !== FOLDER_MIME) { k.id = k.shortcutDetails.targetId; k.mimeType = k.shortcutDetails.targetMimeType; }
    if (!supported(k)) { acc.skipped++; continue; }
    if (acc.files.some(x => x.id === k.id)) continue;
    acc.files.push(k);
    if (acc.files.length > JRN_DRIVE.maxFiles) throw new DriveError('toomany', MSG.toomany());
  }
  prog.listed(acc.files.length);
}

// ---------- download one file straight from Google ----------
const DL = 'https://drive.usercontent.google.com/download';
function sniff(b) {   // type from the first bytes, for files Drive labels as generic binary
  const s = (i, n) => String.fromCharCode(...b.subarray(i, i + n));
  if (b[0] === 0xFF && b[1] === 0xD8) return ['image/jpeg', 'jpg'];
  if (b[0] === 0x89 && s(1, 3) === 'PNG') return ['image/png', 'png'];
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return ['image/webp', 'webp'];
  if (s(0, 3) === 'GIF') return ['image/gif', 'gif'];
  if (s(4, 4) === 'ftyp') return /qt/.test(s(8, 4)) ? ['video/quicktime', 'mov'] : ['video/mp4', 'mp4'];
  if (s(0, 4) === '\x1aE\xdf\xa3') return ['video/webm', 'webm'];
  if (s(128, 4) === 'DICM') return ['application/dicom', 'dcm'];
  if (s(0, 2) === 'PK') return ['application/zip', 'zip'];
  if (s(0, 4) === 'II*\0' || s(0, 4) === 'MM\0*') return ['image/tiff', 'tif'];
  return null;
}
async function download(f, onBytes) {
  let u;
  if (JRN_DRIVE.apiKey) {   // Drive API v3 media download, straight from Google to this browser
    u = new URL(API + '/' + encodeURIComponent(f.id)); u.searchParams.set('alt', 'media'); u.searchParams.set('supportsAllDrives', 'true'); u.searchParams.set('key', JRN_DRIVE.apiKey);
    if (f.rk) u.searchParams.set('resourceKey', f.id + '/' + f.rk);
  } else {                 // no key: the pass-through on the share service streams the public file back (stores and logs nothing)
    if (!JRN_DRIVE.fileProxy) throw new DriveError('nokey', MSG.nokey);
    u = new URL(JRN_DRIVE.fileProxy); u.searchParams.set('id', f.id); if (f.rk) u.searchParams.set('rk', f.rk);
  }
  let r;
  try { r = await fetch(u, {credentials: 'omit'}); } catch { throw new DriveError('network', MSG.network); }
  if (r.status === 403 || r.status === 404 || r.status === 401) throw new DriveError('private', MSG.private);
  if (!r.ok) throw new DriveError('network', MSG.network);
  const ct = (r.headers.get('Content-Type') || '').toLowerCase();
  const blob = await r.blob(); onBytes && onBytes(blob.size);
  if (/text\/html/.test(ct) || /text\/html/.test(blob.type)) {   // a sign-in or warning page instead of the file
    const t = await blob.text();
    if (/accounts\.google\.com|ServiceLogin|Sign in/i.test(t)) throw new DriveError('private', MSG.private);
    throw new DriveError('private', MSG.private);
  }
  let name = f.name || 'drive-scan', type = (f.mimeType || blob.type || '').toLowerCase();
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
  prog.listing();
  for (const l of links) { if (l.kind === 'bad') throw new DriveError('notdrive', MSG.notdrive); await collect(l, acc, 0, prog); }
  if (!acc.files.length) throw new DriveError('empty', MSG.empty);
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
  if (!ok.length) throw new DriveError(failed.some(x => x.why === 'private') ? 'private' : 'network', failed.some(x => x.why === 'private') ? MSG.private : MSG.network);
  return {files: ok, failed, skipped: acc.skipped, listed: acc.files.length};
}

window.JRNDrive = {findLinks, looksLikeLink, fetchLinks, MSG, DriveError, config: JRN_DRIVE};
})();
