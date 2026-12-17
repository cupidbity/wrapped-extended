// Turns stats into a receipt: a header, a list of tear-off sections, and a footer.
// Each section has short summary lines (on the receipt) and detail lines (on its torn-off slip).
// Every value from the data is escaped before it touches HTML.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const n = (x) => Math.round(x).toLocaleString('en-US');
const mins = (ms) => n(ms / 60_000);
const hm = (ms) => { const m = Math.round(ms / 60_000); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; };
const pct = (x) => Math.round(x * 100) + '%';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WDAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const day = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${MON[m - 1]} ${dd}, ${y}`; };
const range = (a, b) => { const [ya, ma, da] = a.split('-').map(Number), [yb, mb, db] = b.split('-').map(Number); return ya === yb ? `${MON[ma - 1]} ${da} to ${MON[mb - 1]} ${db}, ${yb}` : `${day(a)} to ${day(b)}`; };
const hour = (h) => `${h % 12 || 12} ${h < 12 ? 'a.m.' : 'p.m.'}`;
const song = (t) => `${t.track} · ${t.artist}`;

// A value that says "nothing here" (0, 0x, 0%, $0.00, 0 of 12) is left off the receipt.
const isZero = (v) => v === 0 || /^\$?0(\.0+)?(\s|x|%|$)/.test(String(v ?? '').trim());

function lines() {
  const L = [];
  return {
    L,
    row: (l, r) => { if (!isZero(r)) L.push({ t: 'row', l, r: String(r ?? '') }); },
    item: (text) => text && L.push({ t: 'item', text }),
    note: (text) => text && L.push({ t: 'note', text }),
    sub: (text) => L.push({ t: 'subhead', text }),
    bars: (values, labels) => values.some((v) => v > 0) && L.push({ t: 'bars', values, labels }),
    total: (l, r) => { if (!isZero(r)) L.push({ t: 'total', l, r }); },
    // a one-line aside that reacts to the numbers, printed at the end of a section
    quip: (text) => text && L.push({ t: 'quip', text }),
  };
}

// A section prints only if its summary has lines. Empty subheads in a detail are dropped.
function section(out, id, title, sum, det) {
  const a = lines(), b = lines();
  sum(a); det?.(b);
  const detail = b.L.filter((x, i, L) => x.t !== 'subhead' || (L[i + 1] && L[i + 1].t !== 'subhead'));
  if (a.L.length) out.push({ id, title, lines: a.L, detail });
}

// ---- Quips: one aside per section, picked from the numbers (never random, so a
// receipt always says the same thing about the same data).
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const Q = {
  year: (T) => {
    const daysWorth = T.minutes / 1440;
    if (daysWorth >= 30) return `That's ${Math.floor(daysWorth)} full days of music. A whole month, gone, happily.`;
    if (daysWorth >= 7) return `That's ${Math.floor(daysWorth)} full days, back to back. Your headphones deserve a raise.`;
    if (daysWorth >= 1) return `That's ${Math.floor(daysWorth)} full day${daysWorth >= 2 ? 's' : ''} of nonstop music.`;
    return 'Short and sweet. Quality over quantity.';
  },
  artists: (A) => {
    const top = A[0]; if (!top) return '';
    if (top.share >= 0.3) return `${top.name} took ${pct(top.share)} of your year. Is this a fan account?`;
    if (A.length >= 5 && A[4].share >= 0.05) return 'A balanced diet. Nobody hogged the aux.';
    return `${top.name} on top, and it wasn't close.`;
  },
  songs: (t, T) => {
    if (!t) return '';
    if (t.plays >= 300) return `${t.plays} plays. At this point it should be paying rent.`;
    if (t.plays >= 100) return `${t.track} is basically your ringtone now.`;
    return 'You spread the love around. Very fair of you.';
  },
  after: (A, source) => {
    if (A.minutes >= 1000) return `${source === 'apple' ? 'The recaps' : 'Wrapped'} clocked out early. You clearly didn't.`;
    return 'The year wasn\'t over just because the recap was.';
  },
  clock: (C) => {
    if (C.nightShare >= 0.25) return 'Certified 2 a.m. listener. Please go to sleep.';
    if (C.peakHour >= 5 && C.peakHour < 11) return 'A morning person, with a soundtrack.';
    if (C.peakHour >= 11 && C.peakHour < 17) return 'Main-character afternoons.';
    return 'Evenings are for the good songs.';
  },
  obsession: (O) => {
    if (O.plays >= 30) return 'Your neighbors know every word by now, too.';
    if (O.plays >= 10) return 'One more time. And one more. And one more.';
    return 'A song worth repeating, apparently.';
  },
  skipped: (t) => t && (t.avgSec <= 5 ? `You gave it ${t.avgSec} seconds. Every time.` : "It's not you, it's the intro."),
  session: (X) => {
    if (X.ms >= 6 * 3_600_000) return "That's not a session, that's a residency.";
    if (X.ms >= 3 * 3_600_000) return 'Longer than most movies. No intermission.';
    return 'A solid sit-down. Respect.';
  },
  comfort: () => 'Your emotional support song.',
  ghosted: (G) => `Left on read since ${MONTH[+G.lastDay.slice(5, 7) - 1]}.`,
  searches: (q) => q && (q.times > 1 ? `You searched it ${q.times} times and never pressed play. Mysterious.` : 'Searched with intent. Played with none.'),
  saved: (V) => (V.never / V.saved >= 0.5 ? 'Liked, never loved. Over half of them.' : 'Liked, never loved.'),
  abandoned: (P) => (P.share >= 0.8 ? 'This playlist is still waiting by the phone.' : 'It had potential.'),
  banned: (B) => (B.count === 1 ? 'Banished. Justice served.' : `${B.count} songs banished. You hold grudges, and that's valid.`),
  ads: (labels) => (labels.length ? "The ad team has thoughts. Some of them are even right." : ''),
  bill: (c, T) => {
    if (!c) return `${n(T.ms / 3_600_000)} hours. No refunds, no regrets.`;
    if (c.perHour < 0.1) return `Under ${Math.ceil(c.perHour * 100)}¢ an hour. Cheaper than a gumball.`;
    if (c.perHour < 1) return 'Cheaper per hour than literally any concert.';
    return 'Pricey per hour. Time to listen more, obviously.';
  },
};

export function buildReceipt(s, meta = {}) {
  const head = [];
  head.push({ t: 'title', text: 'Wrapped, extended' }, { t: 'sub', text: "The receipt Wrapped didn't print" }, { t: 'gap' });
  head.push({ t: 'row', l: 'Order', r: '#' + orderNo(s) });
  head.push({ t: 'row', l: 'Period', r: range(s.totals.from, s.totals.to) });
  head.push({ t: 'row', l: 'Cashier', r: 'AI DJ' });
  if (meta.sample) head.push({ t: 'row', l: 'Customer', r: 'Sample listener' });

  const S = [];
  const T = s.totals;
  section(S, 'year', 'Your year', ({ row, quip }) => {
    row('Minutes listened', n(T.minutes));
    row('Plays', n(T.plays));
    row('Different songs', n(T.tracks));
    row('Different artists', n(T.artists));
    row('Days you pressed play', n(T.days));
    quip(Q.year(T));
  }, ({ row, note }) => {
    row('Minutes on a listening day', n(T.perDay));
    if (T.busiest) row('Busiest day', `${day(T.busiest.day)}, ${n(T.busiest.minutes)} min`);
    row('Longest run of days in a row', T.streak > 1 ? `${T.streak} days` : 0);
    row('Songs you skipped', T.skips ? `${n(T.skips)} (${pct(T.skipRate)})` : 0);
    note('A play is 30 seconds or more. Anything shorter counts as a skip.');
  });

  section(S, 'artists', 'Top artists', ({ row, quip }) => {
    s.topArtists.slice(0, 5).forEach((a, i) => row(`${i + 1}  ${a.name}`, mins(a.ms) + ' min'));
    quip(Q.artists(s.topArtists));
  }, ({ row, note }) => {
    s.topArtists.forEach((a, i) => row(`${i + 1}  ${a.name}`, `${pct(a.share)} of your time`));
    if (s.topArtists[0]) note(`${s.topArtists[0].name} alone was ${n(s.topArtists[0].ms / 3_600_000)} hours of your year.`);
  });

  section(S, 'songs', 'Top songs', ({ row, quip }) => {
    s.topTracks.slice(0, 5).forEach((t, i) => row(`${i + 1}  ${t.track}`, t.plays + 'x'));
    quip(Q.songs(s.topTracks[0], T));
  }, ({ row }) => {
    s.topTracks.forEach((t, i) => row(`${i + 1}  ${song(t)}`, `${t.plays}x, ${mins(t.ms)} min`));
  });

  const A = s.afterWrapped;
  if (A) section(S, 'after', meta.source === 'apple' ? 'Since November 16' : "The part Wrapped didn't count", ({ row, note, item, quip }) => {
    note(meta.source === 'apple' ? 'The weeks year-end recaps usually miss:' : 'Wrapped stopped counting on Nov 15. Since then:');
    row('Minutes since Nov 16', n(A.minutes));
    if (A.top) { note(`On repeat, ${A.top.plays} times:`); item(song(A.top)); }
    quip(Q.after(A, meta.source));
  }, ({ row, sub }) => {
    row('Days you listened', n(A.days));
    if (A.artist) row('Top artist', `${A.artist.name}, ${n(A.artist.minutes)} min`);
    sub('Top songs since Nov 16'); A.tops.forEach((t, i) => row(`${i + 1}  ${song(t)}`, t.plays + 'x'));
  });

  const C = s.clock;
  section(S, 'clock', 'Listening clock', ({ row, bars, quip }) => {
    bars(C.byHour, ['12a', '6a', '12p', '6p', '11p']);
    row('Peak hour', hour(C.peakHour));
    row('Midnight to 5 a.m.', pct(C.nightShare));
    quip(Q.clock(C));
  }, ({ row, bars, sub, note }) => {
    sub('By day of the week');
    bars(C.byWeekday, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    row('Your biggest day of the week', WDAY[C.peakDay]);
    sub('Your five biggest hours');
    const total = C.byHour.reduce((a, b) => a + b, 0) || 1;
    C.byHour.map((ms, h) => ({ ms, h })).sort((a, b) => b.ms - a.ms).slice(0, 5)
      .forEach(({ ms, h }) => row(hour(h), `${pct(ms / total)} of your listening`));
    note("Times are in your device's time zone.");
  });

  const O = s.obsession;
  if (O) section(S, 'obsession', 'Obsession day', ({ row, item, quip }) => {
    item(song(O));
    row(day(O.day), `played ${O.plays} times`);
    quip(Q.obsession(O));
  }, ({ row, sub }) => {
    row('First play that day', hour(O.firstHour));
    row('Last play that day', hour(O.lastHour));
    sub('Other days a song was on repeat'); O.runners.forEach((r) => row(`${r.track}, ${day(r.day)}`, r.plays + 'x'));
  });

  if (s.skipped.length) section(S, 'skipped', "Couldn't commit", ({ row, quip }) => {
    s.skipped.slice(0, 3).forEach((t) => row(t.track, `skipped ${t.skips} of ${t.starts}`));
    quip(Q.skipped(s.skipped[0]));
  }, ({ row, note }) => {
    s.skipped.forEach((t) => row(song(t), `${t.skips} of ${t.starts}, after ${t.avgSec}s`));
    note('Songs you started at least 5 times and skipped at least half the time.');
  });

  const X = s.session;
  if (X) section(S, 'session', 'Longest session', ({ row, note, item, quip }) => {
    row(`${day(X.day)}, ${hour(X.startHour)}`, hm(X.ms));
    row('Songs', n(X.tracks));
    if (X.lastTrack) { note('The song that ended it:'); item(song({ track: X.lastTrack, artist: X.lastArtist })); }
    quip(Q.session(X));
  }, ({ row, sub, note }) => {
    row('Different artists', n(X.artists));
    row('Skips along the way', n(X.skips));
    if (X.topArtist) row('Most played in it', `${X.topArtist.name}, ${X.topArtist.plays}x`);
    sub('It started with'); X.opened.forEach((t) => row(t.track, t.artist));
    sub('It wound down with'); X.closed.forEach((t) => row(t.track, t.artist));
    note('A session keeps going until there are 10 quiet minutes.');
  });

  const K = s.comfort;
  if (K) section(S, 'comfort', 'Comfort song', ({ item, note, quip }) => {
    item(song(K));
    note(`Not your #1, but you came back to it on ${K.days} different days.`);
    quip(Q.comfort(K));
  }, ({ row, bars, sub }) => {
    row('Plays', n(K.plays));
    sub('Plays by month');
    bars(K.months, ['Jan', 'Apr', 'Jul', 'Oct', 'Dec']);
  });

  const G = s.ghosted;
  if (G) section(S, 'ghosted', 'Ghosted', ({ row, item, quip }) => {
    item(song(G));
    row(`${G.plays} plays, then nothing`, '');
    row('Last played', day(G.lastDay));
    quip(Q.ghosted(G));
  }, ({ row, bars, sub }) => {
    row('Days since', n(G.daysSince));
    sub('Plays by month');
    bars(G.months, ['Jan', 'Apr', 'Jul', 'Oct', 'Dec']);
    sub('Also ghosted'); G.others.forEach((t) => row(song(t), `last ${day(t.lastDay)}`));
  });

  const SQ = s.searches;
  if (SQ) section(S, 'searches', 'Searched, never played', ({ row, quip }) => {
    SQ.top.slice(0, 3).forEach((q) => row(`"${q.query}"`, q.times > 1 ? `${q.times}x` : ''));
    quip(Q.searches(SQ.top[0]));
  }, ({ row, note }) => {
    SQ.top.forEach((q) => row(`"${q.query}"`, q.times > 1 ? `${q.times}x` : ''));
    note(`${n(SQ.unmatched)} of your ${n(SQ.total)} searches never matched a song or artist you played.`);
  });

  const V = s.savedNeverPlayed;
  if (V) section(S, 'saved', 'Saved, never played', ({ row, item, quip }) => {
    row('Liked songs with no plays', `${V.never} of ${V.saved}`);
    item('For example, ' + song(V.example));
    quip(Q.saved(V));
  }, ({ item, note }) => {
    V.list.forEach((t) => item(song(t)));
    if (V.never > V.list.length) note(`and ${n(V.never - V.list.length)} more.`);
  });

  const P = s.abandoned;
  if (P) section(S, 'abandoned', 'Abandoned playlist', ({ row, item, quip }) => {
    item(P.name);
    row('Never played', `${P.unplayed} of ${P.size} songs`);
    quip(Q.abandoned(P));
  }, ({ row, item, sub, note }) => {
    if (P.lastModified) row('Last changed', P.lastModified.length === 10 ? day(P.lastModified) : P.lastModified);
    sub('Songs in it you never played'); P.list.forEach((t) => item(song(t)));
    sub('Runners-up'); P.others.forEach((o) => row(o.name, `${o.unplayed} of ${o.size}`));
    note('Counts plays in your download only, which covers about a year.');
  });

  const B = s.banned;
  if (B) section(S, 'banned', 'Hidden from you', ({ row, quip }) => {
    row('Songs you hid', n(B.count));
    quip(Q.banned(B));
  }, ({ item }) => { B.list.forEach((t) => item(song(t))); });

  if (s.labels.length || s.segment) section(S, 'ads', 'What the ads think you are', ({ item, note, quip }) => {
    s.labels.slice(0, 4).forEach((l) => item(l));
    if (s.segment) { note(`To ${s.segment.artist}, you're filed under:`); item(s.segment.segment); }
    quip(Q.ads(s.labels));
  }, ({ item, note }) => {
    s.labels.slice(4).forEach((l) => item(l));
    note('Cleaned up from the ad labels in your download. Spotify and its ad partners attach these to your account.');
  });

  section(S, 'bill', 'The bill', ({ row, total, quip }) => {
    if (s.cost) row(`${meta.source === 'apple' ? 'Apple Music' : 'Premium'}, ${s.cost.months} months at $${s.cost.price.toFixed(2)}`, '$' + (s.cost.price * s.cost.months).toFixed(2));
    total('Total hours', n(T.ms / 3_600_000));
    if (s.cost) total('Cost per hour', '$' + s.cost.perHour.toFixed(2));
    quip(Q.bill(s.cost, T));
  }, ({ row, note }) => {
    if (s.cost) row('Cost per play', '$' + s.cost.perPlay.toFixed(3));
    row('Hours per month', n(T.ms / 3_600_000 / Math.max(1, s.cost?.months || 12)));
    if (!s.cost) note('Add what you pay a month in Settings to see the cost per hour.');
  });

  const foot = [{ t: 'gap' }, { t: 'sub', text: 'Thank you for listening' }, { t: 'sub', text: 'No refunds on skipped songs' }, { t: 'barcode', seed: orderNo(s) }];
  return { head, sections: S, foot };
}

function orderNo(s) {
  const k = `${s.totals.ms}|${s.totals.plays}|${s.totals.from}`;
  let h = 2166136261;
  for (const c of k) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return String(h >>> 0).padStart(10, '0').slice(0, 10);
}

export function linesHtml(L) {
  return L.map((x) => {
    switch (x.t) {
      case 'title': return `<h2 class="r-title">${esc(x.text)}</h2>`;
      case 'sub': return `<p class="r-sub">${esc(x.text)}</p>`;
      case 'subhead': return `<p class="r-subhead">${esc(x.text)}</p>`;
      case 'gap': return `<div class="r-gap"></div>`;
      case 'row': return `<p class="r-row"><span>${esc(x.l)}</span>${x.r ? `<b>${esc(x.r)}</b>` : ''}</p>`;
      case 'item': return `<p class="r-item">${esc(x.text)}</p>`;
      case 'note': return `<p class="r-note">${esc(x.text)}</p>`;
      case 'quip': return `<p class="r-quip">${esc(x.text)}</p>`;
      case 'total': return `<p class="r-row r-total"><span>${esc(x.l)}</span><b>${esc(x.r)}</b></p>`;
      case 'bars': {
        const max = Math.max(...x.values) || 1;
        const bars = x.values.map((v) => `<i style="height:${Math.max(3, (v / max) * 100).toFixed(1)}%"></i>`).join('');
        return `<div class="r-bars" aria-hidden="true">${bars}</div><p class="r-axis" aria-hidden="true">${x.labels.map((l) => `<span>${esc(l)}</span>`).join('')}</p>`;
      }
      case 'barcode': return `<div class="r-barcode" aria-hidden="true">${barcode(x.seed)}</div><p class="r-sub">${esc(x.seed)}</p>`;
      default: return '';
    }
  }).join('');
}

function barcode(seed) {
  let h = Number(seed) || 1, x = 0, out = '';
  const r = () => ((h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0) % 4) + 1;
  while (x < 236) { const w = r(); out += `<rect x="${x}" width="${w}" height="44"/>`; x += w + r(); }
  return `<svg viewBox="0 0 240 44" preserveAspectRatio="none">${out}</svg>`;
}

// Plain text, 40 columns, for the Copy button. Includes every section's summary.
export function toText(rc, width = 40) {
  const center = (t) => ' '.repeat(Math.max(0, Math.floor((width - t.length) / 2))) + t;
  const wrap = (t) => {
    const rows = []; let cur = '';
    for (const w of t.split(' ')) {
      if (cur && (cur + ' ' + w).length > width) { rows.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w;
    }
    return [...rows, cur].join('\n');
  };
  const pair = (l, r) => {
    if (!r) return wrap(l);
    if (l.length + r.length + 1 <= width) return l + ' '.repeat(width - l.length - r.length) + r;
    return wrap(l) + '\n' + r.padStart(width);
  };
  const out = [];
  const put = (L) => {
    for (const x of L) {
      if (x.t === 'title') out.push(center(x.text.toUpperCase()));
      else if (x.t === 'sub') out.push(center(x.text));
      else if (x.t === 'subhead') out.push('', x.text);
      else if (x.t === 'gap') out.push('');
      else if (x.t === 'row' || x.t === 'total') out.push(pair(x.l, x.r));
      else if (x.t === 'item' || x.t === 'note') out.push(wrap(x.text));
      else if (x.t === 'quip') out.push(wrap('* ' + x.text));
      else if (x.t === 'bars') { const max = Math.max(...x.values) || 1; out.push(x.values.map((v) => ' ▁▂▃▄▅▆▇█'[Math.round((v / max) * 8)]).join('')); }
      else if (x.t === 'barcode') out.push(center('|| ||| | || ||| || |'), center(x.seed));
    }
  };
  put(rc.head);
  for (const s of rc.sections) { out.push('-'.repeat(width), s.title.toUpperCase()); put(s.lines); }
  out.push('-'.repeat(width));
  put(rc.foot);
  return out.join('\n');
}
