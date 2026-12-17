// POST /api/report: saves one anonymous error report as a private file in Vercel Blob,
// under reports/<date>/<kind>-<random>.json. Browse them in the Vercel dashboard
// (Storage → your Blob store) or with `npm run errors`.
//
// The first time a NEW kind of error shows up, it also posts to Discord (if the
// DISCORD_WEBHOOK_URL env var is set). Repeats of the same error stay quiet.
//
// No IP address, user agent string or cookie is stored: only what clean() lets through.
import { put, head } from '@vercel/blob';
import { clean } from './_clean.js';

const MAX_BYTES = 8_000;
// A light guard against floods, per running instance: at most 60 reports a minute.
let windowStart = 0, count = 0;

export async function POST(request) {
  const now = Date.now();
  if (now - windowStart > 60_000) { windowStart = now; count = 0; }
  if (++count > 60) return new Response(null, { status: 429 });

  const text = await request.text();
  if (text.length > MAX_BYTES) return new Response(null, { status: 413 });
  let body;
  try { body = JSON.parse(text); } catch { return new Response(null, { status: 400 }); }

  const report = clean(body);
  if (!report) return new Response(null, { status: 400 });
  report.at = new Date(now).toISOString();

  const day = report.at.slice(0, 10);
  await put(`reports/${day}/${report.kind}.json`, JSON.stringify(report, null, 2), {
    access: 'private', addRandomSuffix: true, contentType: 'application/json',
  });

  try { await alertIfNew(report); } catch { /* an alert failing must never lose the report */ }
  return new Response(null, { status: 204 });
}

// What makes two errors "the same": kind, type, step and the top code position (without the
// version hash, so one bug stays one alert across deploys unless the code moved).
export function signature(r) {
  const top = (r.where[0] || '').replace(/^assets\/app-[0-9a-f]+\.js/, 'app.js');
  return [r.kind, r.error, r.step || '', top].join('|');
}

async function alertIfNew(r) {
  const hook = process.env.DISCORD_WEBHOOK_URL;
  if (!hook) return;
  const sig = signature(r);
  const marker = `seen/${await sha(sig)}.json`;
  try { await head(marker); return; } catch { /* not seen before */ }
  await put(marker, JSON.stringify({ sig, first: r.at }), { access: 'private', contentType: 'application/json', addRandomSuffix: false });
  // The alerts channel is a forum: each new kind of error opens its own post (thread_name).
  // If the webhook ever points at a plain text channel, Discord rejects thread_name, so retry without it.
  const send = (extra) => fetch(hook, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: message(r), allowed_mentions: { parse: [] }, ...extra }),
  });
  const res = await send({ thread_name: postTitle(r) });
  if (res.status === 400) await send({});
}

export function postTitle(r) {
  return `${r.error} · ${r.step || r.kind} · ${r.browser}`.slice(0, 100);
}

// Built only from the cleaned report: fixed words, code positions, file and column names.
export function message(r) {
  const lines = [
    `**New error on Wrapped, extended**`,
    `\`${r.kind}\` · \`${r.error}\`${r.step ? ` · ${r.step}` : ''} · ${r.browser} · version \`${r.version}\``,
  ];
  if (r.where.length) lines.push(`at \`${r.where.slice(0, 3).join('` ← `')}\``);
  for (const f of r.layout?.files || []) lines.push(`file \`${f.name}\` [${f.kind}]: ${f.fields.length ? f.fields.slice(0, 12).join(', ') : '(no fields)'}`);
  if (r.layout?.otherFiles) lines.push(`+ ${r.layout.otherFiles} other files skipped`);
  lines.push('Run `npm run errors` for details. Repeats of this error won\'t ping again.');
  return lines.join('\n').slice(0, 1900);
}

async function sha(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}
