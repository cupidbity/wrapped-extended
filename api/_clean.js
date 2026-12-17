// Server-side check of an incoming error report. The browser already strips
// everything personal (src/report.js), but the server never trusts that: it
// rebuilds the report from allowed fields only, with fixed-size limits.
// Files starting with "_" in api/ are helpers, not endpoints.

const WORD = /^[\w .:-]{1,60}$/;
const FRAME = /^(?:assets\/)?[\w.-]+\.js:\d{1,7}:\d{1,7}$/;
const KINDS = ['crash', 'promise', 'load', 'format'];
const word = (v, fallback) => (typeof v === 'string' && WORD.test(v) ? v : fallback);

export function clean(body) {
  if (!body || typeof body !== 'object') return null;
  const r = {
    kind: KINDS.includes(body.kind) ? body.kind : null,
    error: word(body.error, 'Error'),
    where: Array.isArray(body.where) ? body.where.filter((f) => typeof f === 'string' && FRAME.test(f)).slice(0, 6) : [],
    step: word(body.step, undefined),
    version: word(body.version, 'unknown'),
    browser: word(body.browser, 'Other'),
  };
  if (!r.kind) return null;
  const L = body.layout;
  if (L && typeof L === 'object') {
    r.layout = {
      files: (Array.isArray(L.files) ? L.files : []).slice(0, 20).map((f) => ({
        kind: word(f?.kind, 'unknown'),
        name: word(f?.name, 'unrecognised name'),
        fields: (Array.isArray(f?.fields) ? f.fields : []).filter((x) => typeof x === 'string' && WORD.test(x)).slice(0, 40),
      })),
      otherFiles: Math.min(Math.max(0, Number(L.otherFiles) | 0), 100000),
    };
  }
  return r;
}
