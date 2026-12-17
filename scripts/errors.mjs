// Lists the error reports the live site has collected, newest first, grouped by
// what went wrong so repeats show up as one line with a count.
//
// One-time setup, from this folder:   npx vercel link   then   npx vercel env pull .env.local
// Then any time:                       npm run errors            (or: npm run errors -- 2026-12-20)
import { list, get } from '@vercel/blob';
import { readFile } from 'node:fs/promises';
import { SourceMapConsumer } from 'source-map-js';

// Where the live site is, to fetch each version's source map (set SITE=... to override).
const SITE = process.env.SITE || 'https://wrapped-extended.vercel.app';
const maps = new Map();
async function original(frame) {
  const m = frame.match(/^assets\/app-([0-9a-f]+)\.js:(\d+):(\d+)$/);
  if (!m) return frame;
  if (!maps.has(m[1])) {
    maps.set(m[1], fetch(`${SITE}/assets/app-${m[1]}.js.map`).then((r) => (r.ok ? r.json() : null)).then((j) => j && new SourceMapConsumer(j)).catch(() => null));
  }
  const c = await maps.get(m[1]);
  const p = c?.originalPositionFor({ line: +m[2], column: +m[3] - 1 });
  return p?.source ? `${p.source.replace(/^(\.\.\/)+/, '')}:${p.line}` : frame;
}

// Load the Blob credentials from .env.local (gitignored) if they aren't already set:
// BLOB_READ_WRITE_TOKEN, or BLOB_STORE_ID with VERCEL_OIDC_TOKEN (that one expires; re-run `npx vercel env pull .env.local`).
try {
  for (const line of (await readFile('.env.local', 'utf8')).split('\n')) {
    const m = line.match(/^(BLOB_READ_WRITE_TOKEN|BLOB_STORE_ID|VERCEL_OIDC_TOKEN)=["']?(.*?)["']?$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
} catch { /* no .env.local: rely on the environment */ }

if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) {
  console.log('No Blob credentials in .env.local. Connect a Blob store to this project in Vercel (tick Development),');
  console.log('then run: npx vercel env pull .env.local');
  process.exit(1);
}

const day = process.argv[2] || '';
const reports = [];
let cursor;
do {
  const page = await list({ prefix: `reports/${day}`, cursor, limit: 1000 });
  for (const b of page.blobs) {
    const r = await get(b.pathname, { access: 'private' });
    if (r?.stream) reports.push(JSON.parse(await new Response(r.stream).text()));
  }
  cursor = page.hasMore ? page.cursor : undefined;
} while (cursor);

if (!reports.length) { console.log('No error reports yet.'); process.exit(0); }

const groups = new Map();
for (const r of reports) {
  const key = [r.kind, r.error, r.step || '', r.where?.[0] || ''].join(' | ');
  const g = groups.get(key) || { count: 0, last: '', browsers: new Set(), versions: new Set(), example: r };
  g.count++; g.browsers.add(r.browser); g.versions.add(r.version);
  if (r.at > g.last) { g.last = r.at; g.example = r; }
  groups.set(key, g);
}

for (const [key, g] of [...groups].sort((a, b) => b[1].last.localeCompare(a[1].last))) {
  console.log(`\n${g.count}x  ${key}`);
  console.log(`    last ${g.last}  ·  ${[...g.browsers].join(', ')}  ·  version ${[...g.versions].join(', ')}`);
  if (g.example.where?.length) console.log(`    at ${(await Promise.all(g.example.where.map(original))).join('  ←  ')}`);
  for (const f of g.example.layout?.files || []) console.log(`    file ${f.name} [${f.kind}]: ${f.fields.join(', ') || '(no fields)'}`);
  if (g.example.layout?.otherFiles) console.log(`    + ${g.example.layout.otherFiles} other files skipped`);
}
console.log(`\n${reports.length} report(s) in ${groups.size} group(s).`);
