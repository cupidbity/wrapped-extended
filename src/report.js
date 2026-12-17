// Anonymous error reports, sent automatically to this site's own /api/report.
//
// A report says WHAT went wrong and WHERE in our code: the error type, file:line
// positions in our own scripts, the page version and the browser family. When a
// data download doesn't match what the page expects, it also lists the file
// names and column / field names it found, so the reader can be fixed.
//
// It never includes error message text (browsers sometimes quote file contents
// in it), songs, artists, times, searches, playlist names, or the name of the
// zip someone dropped. `shape()` below is the only thing that builds a report.

const VERSION = (import.meta.url.match(/app-([0-9a-f]{6,})\.js/) || [])[1] || 'dev';
const MAX_PER_VISIT = 5;
const sent = new Set();
// Same rule as analytics: only the deployed site reports, never local testing or previews.
const enabled = typeof location !== 'undefined' && !/^(localhost|127\.0\.0\.1)$|claude|claudeusercontent/.test(location.hostname);

// file:line:col for frames in our own scripts only. Message text is dropped.
export function frames(stack) {
  const out = [];
  for (const m of String(stack || '').matchAll(/\/((?:assets\/)?[\w.-]+\.js):(\d+):(\d+)/g)) {
    out.push(`${m[1]}:${m[2]}:${m[3]}`);
    if (out.length === 6) break;
  }
  return out;
}

function browser() {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const name = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Other';
  const mobile = /Mobi|iPhone|Android/.test(ua);
  return `${name}${mobile ? ' mobile' : ''}`;
}

// The only place a report is built. Every value is a fixed word, a number, or a
// name of a file or column that the page recognised; nothing free-form.
const WORD = /^[\w .:-]{1,60}$/;
export function shape({ kind, error, layout, step }) {
  const r = {
    kind: ['crash', 'promise', 'load', 'format'].includes(kind) ? kind : 'crash',
    error: WORD.test(error?.name || '') ? error.name : 'Error',
    where: frames(error?.stack),
    step: WORD.test(step || '') ? step : undefined,
    version: VERSION,
    browser: browser(),
  };
  if (layout) {
    r.layout = {
      files: (layout.files || []).slice(0, 20).map((f) => ({
        kind: WORD.test(f.kind || '') ? f.kind : 'unknown',
        name: WORD.test(f.name || '') ? f.name : 'unrecognised name',
        fields: (f.fields || []).filter((x) => WORD.test(x)).slice(0, 40),
      })),
      otherFiles: Number(layout.otherFiles) || 0,
    };
  }
  return r;
}

export function report(input) {
  if (!enabled || sent.size >= MAX_PER_VISIT) return;
  const body = shape(input);
  const key = `${body.kind}|${body.error}|${body.where[0] || ''}|${body.step || ''}`;
  if (sent.has(key)) return;
  sent.add(key);
  try {
    fetch('/api/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
  } catch { /* reporting must never break the page */ }
}

export function watchErrors() {
  if (typeof addEventListener === 'undefined') return;
  addEventListener('error', (e) => report({ kind: 'crash', error: e.error || { name: 'Error', stack: `/${(e.filename || '').split('/').pop()}:${e.lineno}:${e.colno}` } }));
  addEventListener('unhandledrejection', (e) => report({ kind: 'promise', error: e.reason instanceof Error ? e.reason : { name: 'Rejection' } }));
}
