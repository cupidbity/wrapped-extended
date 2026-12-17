import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { computeStats, cleanLabels } from '../src/stats.js';
import { addFile, emptyData, finish, kindOf } from '../src/load.js';
import { sampleFiles } from '../src/sample.js';

const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

function loadSample() {
  const out = emptyData();
  for (const [name, text] of Object.entries(sampleFiles())) addFile(out, name, text);
  return out;
}

const extrasOf = (d) => ({ searches: d.searches, library: d.library, banned: d.banned, playlists: d.playlists, inferences: d.inferences, marquee: d.marquee });

test('loader reads only allowlisted files and survives a BOM', () => {
  const d = loadSample();
  assert.equal(d.skipped, 1); // Userdata.json
  assert.ok(!d.read.includes('Userdata.json'));
  assert.ok(d.streams.length > 5000);
  assert.ok(d.searches.length > 0 && d.inferences.length > 0);
  for (const n of ['Identity.json', 'Payments.json', 'Userdata.json', 'Identifiers.json', 'StreamingHistory_podcast_0.json']) assert.equal(kindOf(n), null, n);
  assert.equal(kindOf('MyData/StreamingHistory_music_3.json'), 'basic');
  assert.equal(kindOf('Spotify Extended Streaming History/Streaming_History_Audio_2025-2026_4.json'), 'extended');
});

test('extended history: never copies IP or country, and replaces the basic history', () => {
  const out = emptyData();
  addFile(out, 'StreamingHistory_music_0.json', JSON.stringify([{ endTime: '2026-03-01 10:00', artistName: 'A', trackName: 'T', msPlayed: 200000 }]));
  const basic = out.streams.length;
  addFile(out, 'Streaming_History_Audio_2026.json', JSON.stringify([{
    ts: '2026-03-01T10:00:00Z', ms_played: 200000, conn_country: 'XX', ip_addr: '0.0.0.0', ip_addr_decrypted: '0.0.0.0', username: 'u',
    master_metadata_track_name: 'T', master_metadata_album_artist_name: 'A', master_metadata_album_album_name: 'Al', skipped: false,
  }]));
  finish(out, basic);
  assert.equal(out.streams.length, 1);
  const keys = Object.keys(out.streams[0]).sort();
  assert.deepEqual(keys, ['album', 'artist', 'ms', 'skipped', 'track', 'ts']);
});

test('sample data produces every planted story', () => {
  const d = loadSample();
  const s = computeStats(d.streams, extrasOf(d), { tz, price: 11.99 });
  assert.equal(s.obsession.track, 'Heart on a Breadboard');
  assert.ok(s.obsession.plays >= 41 && s.obsession.plays < 60, 'counts that day only');
  assert.match(s.obsession.day, /-08-09$/);
  assert.equal(s.session.lastTrack, 'Goodnight, Solder');
  assert.ok(s.session.ms > 5 * 3_600_000);
  assert.equal(s.ghosted.track, 'Ex Machina Summer');
  assert.ok(s.ghosted.daysSince > 150);
  assert.equal(s.skipped[0].track, 'Fine, Whatever');
  assert.equal(s.comfort.track, 'Pink Noise');
  assert.equal(s.afterWrapped.top.track, 'Snow on the Soldering Iron');
  assert.equal(s.searches.top[0].query, 'rain sounds for studying');
  assert.equal(s.searches.top[0].times, 6);
  assert.equal(s.savedNeverPlayed.never, 4);
  assert.equal(s.abandoned.name, 'gym era (lol)');
  assert.equal(s.banned.count, 1);
  assert.ok(s.segment);
  assert.ok(s.clock.nightShare > 0.25);
  assert.ok(s.cost.perHour > 0);
});

test('ad labels are cleaned up', () => {
  const out = cleanLabels(['3P_Neustar_Eggo Buyers_30Jan2023_US', '1P_Custom_Wrapped_Eligible', 'd7fa11e7-9867-4e0b-af47-8fe83d76295c', '3P_College Students_US_DEPRECATED', '3P_Custom_Ross Competitor Shoppers_06July2021_US']);
  assert.deepEqual(out.sort(), ['Eggo Buyers', 'Ross Competitor Shoppers']);
});

test('empty input gives null, not a crash', () => {
  assert.equal(computeStats([], {}), null);
});

// Optional: point DEMO_DIR at an unzipped example download to smoke-test real file shapes.
const demo = process.env.DEMO_DIR;
test('real-shaped download (DEMO_DIR)', { skip: !demo || !existsSync(demo) }, () => {
  const out = emptyData();
  for (const f of readdirSync(demo)) if (f.endsWith('.json')) addFile(out, f, readFileSync(join(demo, f), 'utf8'));
  const s = computeStats(out.streams, extrasOf(out), { tz: 'UTC', price: 11.99 });
  assert.ok(s && s.totals.plays > 0);
  console.log(JSON.stringify({ read: out.read, skipped: out.skipped, totals: s.totals, session: s.session && { min: Math.round(s.session.ms / 60000), tracks: s.session.tracks }, labels: s.labels, searches: s.searches && { total: s.searches.total, unmatched: s.searches.unmatched }, saved: s.savedNeverPlayed, abandoned: s.abandoned && { size: s.abandoned.size, unplayed: s.abandoned.unplayed } }, null, 1));
});

test('receipt leaves out empty sections and zero values', async () => {
  const { buildReceipt } = await import('../src/receipt.js');
  const d = loadSample();
  const s = computeStats(d.streams, extrasOf(d), { tz, price: 11.99 });
  const full = buildReceipt(s);
  assert.ok(full.sections.some((x) => x.id === 'searches'));
  // nothing searched, nothing saved, nothing hidden, no ads: those sections disappear
  const bare = computeStats(d.streams, {}, { tz, price: 0 });
  const rc = buildReceipt(bare);
  const ids = rc.sections.map((x) => x.id);
  for (const gone of ['searches', 'saved', 'abandoned', 'banned', 'ads']) assert.ok(!ids.includes(gone), gone);
  for (const sec of rc.sections) for (const l of [...sec.lines, ...sec.detail]) if (l.t === 'row') assert.ok(!/^\$?0(\.0+)?(\s|x|%|$)/.test(l.r), `${sec.id}: ${l.l} = ${l.r}`);
  // every section has detail to tear off to
  for (const sec of full.sections) assert.ok(sec.detail.length > 0, sec.id);
});

test('Apple Music Play Activity: reads plays, joins pauses, marks skips, never keeps IP', () => {
  const csv = [
    '\uFEFFApple Id Number,Client IP Address,Event Type,Song Name,Artist Name,Container Artist Name,Play Duration Milliseconds,Event Start Timestamp,Event End Timestamp,End Reason Type,Media Type,Device Identifier',
    '123,10.0.0.1,PLAY_END,"Pink Noise",,"Lavender Ohm",100000,2026-03-01T10:00:00.000Z,2026-03-01T10:01:40.000Z,PLAYBACK_MANUALLY_PAUSED,AUDIO,abc',
    '123,10.0.0.1,PLAY_END,"Pink Noise",,"Lavender Ohm",90000,2026-03-01T10:01:50.000Z,2026-03-01T10:03:20.000Z,NATURAL_END_OF_TRACK,AUDIO,abc',
    '123,10.0.0.1,PLAY_END,"Fine, Whatever","Soft Launch",,4000,2026-03-01T10:03:30.000Z,2026-03-01T10:03:34.000Z,TRACK_SKIPPED_FORWARDS,AUDIO,abc',
    '123,10.0.0.1,LYRIC_DISPLAY,"Pink Noise",,,0,2026-03-01T10:04:00.000Z,,,AUDIO,abc',
    '123,10.0.0.1,PLAY_END,"Some Video","Someone",,200000,2026-03-01T11:00:00.000Z,2026-03-01T11:03:20.000Z,NATURAL_END_OF_TRACK,VIDEO,abc',
  ].join('\r\n');
  const out = emptyData();
  assert.equal(kindOf('Apple_Media_Services/Apple Music Activity/Apple Music Play Activity.csv'), 'apple');
  addFile(out, 'Apple Music Play Activity.csv', csv);
  assert.equal(out.source, 'apple');
  assert.equal(out.streams.length, 2, 'paused song joined, lyric view and video dropped');
  assert.deepEqual(Object.keys(out.streams[0]).sort(), ['artist', 'ms', 'skipped', 'track', 'ts']);
  assert.equal(out.streams[0].artist, 'Lavender Ohm');
  assert.equal(out.streams[0].ms, 190000);
  assert.equal(out.streams[1].track, 'Fine, Whatever');
  assert.equal(out.streams[1].skipped, true);
  assert.ok(!JSON.stringify(out).includes('10.0.0.1'));
});

test('every printed section ends with a quip that reacts to the numbers', async () => {
  const { buildReceipt } = await import('../src/receipt.js');
  const d = loadSample();
  for (const price of [11.99, 0]) {
    const rc = buildReceipt(computeStats(d.streams, extrasOf(d), { tz, price }));
    for (const sec of rc.sections) {
      const q = sec.lines.filter((l) => l.t === 'quip');
      assert.equal(q.length, 1, sec.id);
      assert.ok(q[0].text.length > 8 && !/undefined|NaN/.test(q[0].text), `${sec.id}: ${q[0].text}`);
    }
  }
});

test('error reports never carry message text or data, on either end', async () => {
  const { shape, frames } = await import('../src/report.js');
  const { clean } = await import('../api/_clean.js');
  // A browser JSON error quoting the file contents, the way some browsers do
  const err = new SyntaxError('Unexpected token in JSON at position 3: "trackName":"Pink Noise","artistName":"Lavender Ohm"');
  err.stack = 'SyntaxError: Unexpected token "Pink Noise"\n    at readFile (https://wrapped-extended.vercel.app/assets/app-0123456789.js:1:2345)\n    at https://wrapped-extended.vercel.app/assets/app-0123456789.js:1:999\n    readApple@https://example.com/src/load.js:210:15';
  const layout = { files: [
    { kind: 'apple', name: 'Apple Music Play Activity.csv', fields: ['Song Name', 'Artist Name', 'Play Duration Milliseconds'] },
    { kind: 'basic', name: "my secret mix <3.json", fields: ['endTime', 'trackName', 'x'.repeat(200)] },
  ], otherFiles: 3 };
  const r = shape({ kind: 'load', error: err, layout, step: 'parse apple' });
  const sent = JSON.stringify(r);
  for (const bad of ['Pink Noise', 'Lavender Ohm', 'Unexpected token', 'secret mix', 'xxxxxxxx']) assert.ok(!sent.includes(bad), bad);
  assert.deepEqual(r.where, ['assets/app-0123456789.js:1:2345', 'assets/app-0123456789.js:1:999', 'load.js:210:15']);
  assert.equal(r.layout.files[1].name, 'unrecognised name');
  assert.deepEqual(frames('no frames here'), []);
  // The server rebuilds it from allowed fields only, whatever the browser sends
  const evil = { ...r, message: 'Pink Noise', ip: '1.2.3.4', where: ['<script>', 'assets/app-1.js:1:1'], layout: { files: [{ kind: 'x', name: 'Pink Noise by Lavender Ohm (my fav!!!)?', fields: ['ok', '<b>'] }] } };
  const c = clean(evil);
  assert.ok(!('message' in c) && !('ip' in c));
  assert.deepEqual(c.where, ['assets/app-1.js:1:1']);
  assert.equal(c.layout.files[0].name, 'unrecognised name');
  assert.deepEqual(c.layout.files[0].fields, ['ok']);
  assert.equal(clean({ kind: 'nope' }), null);
});

test('Discord alert: built from the cleaned report only, one alert per kind of error', async () => {
  const { message, signature, postTitle } = await import('../api/report.js');
  const { clean } = await import('../api/_clean.js');
  const base = { kind: 'load', error: 'SyntaxError', step: 'parse apple', version: 'abc1234567', browser: 'Safari mobile',
    where: ['assets/app-abc1234567.js:1:7859'], layout: { files: [{ kind: 'apple', name: 'Apple Music Play Activity.csv', fields: ['Song Name', 'Artist Name'] }], otherFiles: 2 } };
  const r = clean({ ...base, message: 'Pink Noise' });
  const msg = message(r);
  assert.ok(msg.includes('SyntaxError') && msg.includes('Apple Music Play Activity.csv') && !msg.includes('Pink Noise'));
  assert.ok(msg.length < 2000);
  assert.equal(postTitle(r), 'SyntaxError · parse apple · Safari mobile');
  // the same bug in the next deploy (new hash, same position) is the same alert; a different step is new
  assert.equal(signature(r), signature(clean({ ...base, version: 'fff9999999', where: ['assets/app-fff9999999.js:1:7859'] })));
  assert.notEqual(signature(r), signature(clean({ ...base, step: 'parse basic' })));
});
