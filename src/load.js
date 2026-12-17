// Reads a Spotify data download (the .zip, or the .json files from it).
// Only allowlisted files are opened, and from those only the fields listed
// below are copied out. Everything else in the download is never read:
// no identity, payment, user data, IP address or country fields.

const FILES = [
  { kind: 'basic',    re: /(^|\/)StreamingHistory(_music_)?\d+\.json$/i },
  { kind: 'extended', re: /(^|\/)Streaming_History_Audio_[^/]*\.json$/i },
  { kind: 'searches', re: /(^|\/)SearchQueries\.json$/i },
  { kind: 'library',  re: /(^|\/)YourLibrary\.json$/i },
  { kind: 'playlist', re: /(^|\/)Playlist\d*\.json$/i },
  { kind: 'labels',   re: /(^|\/)Inferences\.json$/i },
  { kind: 'marquee',  re: /(^|\/)Marquee\.json$/i },
  // Apple Music (privacy.apple.com → Apple Media Services information)
  { kind: 'apple',    re: /(^|\/)Apple Music Play Activity\.csv$/i },
];

export const kindOf = (name) => FILES.find((f) => f.re.test(name))?.kind || null;

// Some files in the downloads start with a byte-order mark, which parsers reject.
const noBom = (t) => t.replace(/^\uFEFF/, '');
// Field names (never values) of a parsed file: keys of the first record, or of the object.
const fieldNames = (j) => (Array.isArray(j) ? (j[0] && typeof j[0] === 'object' ? Object.keys(j[0]) : []) : j && typeof j === 'object' ? Object.keys(j) : []);

// Some files in the download start with a byte-order mark, which JSON.parse rejects.
export const parseJson = (text) => JSON.parse(text.replace(/^\uFEFF/, ''));

const str = (v) => (typeof v === 'string' ? v : '');

// Each reader copies out only the fields it needs.
const READ = {
  // [{ endTime: "2026-03-01 21:09" (UTC), artistName, trackName, msPlayed }]
  basic: (j, out) => {
    for (const r of Array.isArray(j) ? j : []) {
      out.streams.push({
        ts: Date.parse(str(r.endTime).replace(' ', 'T') + ':00Z'),
        ms: Number(r.msPlayed) || 0, track: str(r.trackName), artist: str(r.artistName),
      });
    }
  },
  // [{ ts: "2026-03-01T21:09:28Z", ms_played, master_metadata_*, skipped, ... }]
  extended: (j, out) => {
    for (const r of Array.isArray(j) ? j : []) {
      out.streams.push({
        ts: Date.parse(str(r.ts)), ms: Number(r.ms_played) || 0,
        track: str(r.master_metadata_track_name), artist: str(r.master_metadata_album_artist_name),
        album: str(r.master_metadata_album_album_name), skipped: r.skipped === true,
      });
    }
  },
  // [{ searchTime: "2026-11-10T15:35:35.129Z[UTC]", searchQuery }]
  searches: (j, out) => {
    for (const r of Array.isArray(j) ? j : []) {
      if (!str(r.searchQuery)) continue;
      out.searches.push({ query: r.searchQuery, ts: Date.parse(str(r.searchTime).replace(/\[.*\]$/, '')) });
    }
  },
  // { tracks: [{ artist, album, track }], bannedTracks: [...], ... }
  library: (j, out) => {
    for (const t of j?.tracks || []) out.library.push({ track: str(t.track), artist: str(t.artist) });
    for (const t of j?.bannedTracks || []) out.banned.push({ track: str(t.track), artist: str(t.artist) });
  },
  // { playlists: [{ name, lastModifiedDate, items: [{ track: { trackName, artistName } }] }] }
  playlist: (j, out) => {
    for (const p of j?.playlists || []) {
      out.playlists.push({
        name: str(p.name), lastModified: str(p.lastModifiedDate),
        tracks: (p.items || []).filter((i) => i?.track).map((i) => ({ track: str(i.track.trackName), artist: str(i.track.artistName) })),
      });
    }
  },
  // { inferences: ["3P_Custom_Eggo Buyers_30Jan2023_US", ...] }
  labels: (j, out) => { for (const s of j?.inferences || []) if (typeof s === 'string') out.inferences.push(s); },
  // [{ artistName, segment }]
  marquee: (j, out) => { for (const m of Array.isArray(j) ? j : []) out.marquee.push({ artist: str(m.artistName), segment: str(m.segment) }); },
};

export function emptyData() {
  return { streams: [], searches: [], library: [], banned: [], playlists: [], inferences: [], marquee: [], read: [], skipped: 0, extended: false, source: null,
    // the shape of what was read (file and field NAMES only), for error reports
    layout: { files: [], otherFiles: 0 } };
}

// Adds one file's text to `out`. Returns false if the file isn't one we read.
export function addFile(out, name, text) {
  const kind = kindOf(name);
  if (!kind) { out.skipped++; out.layout.otherFiles++; return false; }
  const entry = { kind, name: name.split('/').pop(), fields: [] };
  out.layout.files.push(entry);
  if (kind === 'apple') {
    const clean = noBom(text);
    entry.fields = clean.slice(0, clean.search(/\r?\n|$/)).split(',').map((h) => h.replace(/^"|"$/g, '').trim());
    readApple(clean, out);
  } else {
    const json = parseJson(text);
    entry.fields = fieldNames(json);
    READ[kind](json, out);
  }
  if (kind === 'extended') out.extended = true;
  out.source = kind === 'apple' ? 'apple' : out.source === 'apple' ? 'apple' : (kind === 'basic' || kind === 'extended' ? 'spotify' : out.source);
  out.read.push(name.split('/').pop());
  return true;
}

// If both the 1-year and extended histories were dropped, keep the extended one
// (it has skip info) and drop the basic streams so plays aren't counted twice.
export function finish(out, basicCount) {
  if (out.extended && basicCount) out.streams = out.streams.slice(basicCount);
  return out;
}

// Browser entry: a FileList / array of File objects (.zip and/or .json).
export async function loadFiles(files, onProgress = () => {}) {
  const out = emptyData();
  const basic = [], rest = [];
  const queue = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) {
      onProgress(`Opening ${f.name}`);
      await openZip(await f.arrayBuffer(), queue, out, 0);
    } else if (kindOf(f.name) || /Play Activity.*\.csv$/i.test(f.name)) {
      queue.push({ name: f.name, text: () => f.text() });
    } else { out.skipped++; out.layout.otherFiles++; }
  }
  // Basic history first so finish() can drop it if extended history is present.
  for (const q of queue) (kindOf(q.name) === 'basic' ? basic : rest).push(q);
  let i = 0;
  for (const q of [...basic, ...rest]) {
    onProgress(`Reading ${q.name.split('/').pop()} (${++i} of ${queue.length})`);
    try { addFile(out, q.name, await q.text()); }
    catch (e) { e.layout = out.layout; e.step = `parse ${kindOf(q.name)}`; throw e; }
    if (q === basic[basic.length - 1]) out._basicCount = out.streams.length;
  }
  return finish(out, out._basicCount || 0);
}

// Apple puts a zip inside the zip (Apple_Media_Services.zip), so look one or two levels in.
async function openZip(bytes, queue, out, depth) {
  const JSZip = await loadJSZip();
  const zip = await JSZip.loadAsync(bytes);
  const inner = [];
  zip.forEach((path, entry) => {
    if (entry.dir) return;
    if (kindOf(path)) queue.push({ name: path, text: () => entry.async('string') });
    else if (/\.zip$/i.test(path) && depth < 2) inner.push(entry);
    else { out.skipped++; out.layout.otherFiles++; }
  });
  for (const e of inner) await openZip(await e.async('arraybuffer'), queue, out, depth + 1);
}

// JSZip loads only when someone drops a zip.
let jszip;
function loadJSZip() {
  if (globalThis.JSZip) return Promise.resolve(globalThis.JSZip);
  return (jszip ||= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = new URL('./vendor/jszip.min.js', import.meta.url).href; // bundled, so nothing is fetched from elsewhere
    s.onload = () => ok(globalThis.JSZip);
    s.onerror = () => fail(new Error('Could not load the zip reader. Unzip the file and drop the files inside instead.'));
    document.head.append(s);
  }));
}

// ---------------------------------------------------------------- Apple Music

// Calls onRow(cells) for each CSV row. Handles quotes, commas and newlines inside quotes.
export function eachCsvRow(text, onRow) {
  let row = [], cell = '', q = false, i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; }
      cell += c; i++; continue;
    }
    if (c === '"') { q = true; i++; continue; }
    if (c === ',') { row.push(cell); cell = ''; i++; continue; }
    if (c === '\n' || c === '\r') {
      row.push(cell); cell = '';
      if (c === '\r' && text[i + 1] === '\n') i++;
      i++;
      if (row.length > 1 || row[0] !== '') onRow(row);
      row = [];
      continue;
    }
    cell += c; i++;
  }
  if (cell !== '' || row.length) { row.push(cell); onRow(row); }
}

// The only columns read. Everything else in the file (IP address, device, country,
// account numbers) is passed over by the parser and never copied anywhere.
const APPLE_COLS = ['Event Type', 'Song Name', 'Content Name', 'Artist Name', 'Container Artist Name',
  'Play Duration Milliseconds', 'Event Start Timestamp', 'Event End Timestamp', 'End Reason Type', 'Media Type'];
const PLACEHOLDER = /^(various artists|unknown artist)?$/i;
const SKIP_REASONS = new Set(['TRACK_SKIPPED_FORWARDS', 'TRACK_SKIPPED_BACKWARDS']);

function readApple(text, out) {
  let col = null;
  const events = [];
  eachCsvRow(text, (cells) => {
    if (!col) {
      col = {};
      cells.forEach((h, i) => { const k = h.trim(); if (APPLE_COLS.includes(k)) col[k] = i; });
      return;
    }
    const get = (k) => (col[k] === undefined ? '' : (cells[col[k]] || '').trim());
    const type = get('Event Type');
    if (type && type !== 'PLAY_END') return;                   // lyric views and the like
    if (/^video$/i.test(get('Media Type'))) return;              // music videos aren't listening
    const track = get('Song Name') || get('Content Name');
    if (!track) return;
    const ms = Number(get('Play Duration Milliseconds')) || 0;
    if (ms <= 0) return;
    const start = Date.parse(get('Event Start Timestamp'));
    const endTs = Date.parse(get('Event End Timestamp'));
    const ts = Number.isFinite(endTs) ? endTs : Number.isFinite(start) ? start + ms : NaN;
    if (!Number.isFinite(ts)) return;
    // Newer exports often leave Artist Name empty and give the album's artist instead.
    const a = get('Artist Name'), ca = get('Container Artist Name');
    const artist = !PLACEHOLDER.test(a) ? a : !PLACEHOLDER.test(ca) ? ca : 'Unknown artist';
    events.push({ ts, start: Number.isFinite(start) ? start : ts - ms, ms, track, artist, skipped: SKIP_REASONS.has(get('End Reason Type')) });
  });
  // Apple logs one listen as several events when you pause or seek. Join events of the
  // same song less than 30 seconds apart, so a paused song isn't counted as skips.
  events.sort((x, y) => x.ts - y.ts);
  let prev = null;
  for (const e of events) {
    if (prev && prev.track === e.track && prev.artist === e.artist && e.start - prev.ts < 30_000) {
      prev.ms += e.ms; prev.ts = e.ts; prev.skipped = e.skipped; continue;
    }
    prev = { ts: e.ts, ms: e.ms, track: e.track, artist: e.artist, skipped: e.skipped };
    out.streams.push(prev);
  }
}
