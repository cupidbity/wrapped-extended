// A made-up listening year, shaped exactly like the files in a Spotify data
// download, so the sample runs through the same loader as real data.
// Every artist and song here is invented.

const ARTISTS = {
  'Sugar Resistor': ['Heart on a Breadboard', 'Pull-Up Resistor', 'Ten Kilo-Ohms of Love', 'Color Bands', 'Short Circuit Summer'],
  'Lavender Ohm': ['Pink Noise', 'Low Pass', 'Soft Reset', 'Voltage Divider', 'Ground Loop'],
  'Glass Peach': ['Ex Machina Summer', 'Peach Fuzz', 'Window Seat', 'Clear Coat'],
  'Honey Circuit': ['Snow on the Soldering Iron', 'Flux', 'Sticky Situation', 'Honeycomb Infill'],
  'The Solder Girls': ['Goodnight, Solder', 'Cold Joint', 'Tin the Tip', 'Bridge Over Pads'],
  'Soft Launch': ['Fine, Whatever', 'Beta Tester', 'Release Notes', 'Hotfix'],
  'Kitty Kernel': ['Purr Request', 'Segfault', 'Nine Lives', 'Cache Me Outside'],
  'Paper Planets': ['Origami Orbit', 'Paper Moon Pie', 'Crease'],
  'Moth & Moonlight': ['Porch Light', 'Dust Wings', 'Lantern'],
  'DJ Breadboard': ['Jumper Wires', 'Blinky', 'Hello World (Club Mix)'],
  'Static Bloom': ['Fuzz Garden', 'Feedback Flowers', 'Tuning Fork'],
  'Neon Pastel': ['Mint Condition', 'Bubblegum Grid', 'Pastel Goth'],
};

function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n) => String(n).padStart(2, '0');
// "YYYY-MM-DD HH:MM" in UTC, like endTime in the real files.
const utcStamp = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;

// Returns { "filename.json": jsonText, ... }.
// Plays are placed at local clock times in the viewer's own time zone,
// so the listening clock looks the same wherever it's opened.
export function sampleFiles({ year = 2026, endMonth = 12, endDay = 16, seed = 7 } = {}) {
  const r = rng(seed);
  const all = Object.entries(ARTISTS).flatMap(([artist, songs]) => songs.map((track) => ({ artist, track, len: 150_000 + Math.floor(r() * 110_000) })));
  const find = (track) => all.find((s) => s.track === track);
  // Zipf-ish weights so a few songs dominate
  const weights = all.map((_, i) => 1 / (1 + i * 0.35));
  const pickSong = (exclude) => {
    for (;;) {
      let x = r() * weights.reduce((a, b) => a + b, 0);
      for (let i = 0; i < all.length; i++) { x -= weights[i]; if (x <= 0) { if (!exclude?.has(all[i].track)) return all[i]; break; } }
    }
  };

  const history = [];
  const play = (song, at, skip = false) => {
    const ms = skip ? 2_000 + Math.floor(r() * 20_000) : Math.max(31_000, song.len - (r() < 0.2 ? Math.floor(r() * 60_000) : 0));
    const end = new Date(at.getTime() + ms);
    history.push({ endTime: utcStamp(end), artistName: song.artist, trackName: song.track, msPlayed: ms });
    return end;
  };

  const ghost = find('Ex Machina Summer'), skippy = find('Fine, Whatever'), comfort = find('Pink Noise');
  const obsess = find('Heart on a Breadboard'), winter = find('Snow on the Soldering Iron'), closer = find('Goodnight, Solder');
  const notNow = new Set([ghost.track, winter.track, comfort.track]);

  for (let d = new Date(year, 0, 1); d <= new Date(year, endMonth - 1, endDay); d.setDate(d.getDate() + 1)) {
    const m = d.getMonth() + 1, day = d.getDate();
    // keep the planted obsession day and all-nighter clean
    if ((m === 8 && day === 9) || (m === 10 && (day === 3 || day === 4))) continue;
    const sessions = 1 + Math.floor(r() * 3);
    for (let s = 0; s < sessions; s++) {
      // Night-owl leaning: late evenings and after midnight, plus afternoons
      const hour = [23, 0, 1, 2, 22, 15, 16, 21, 13, 10][Math.floor(r() * 10)];
      let t = new Date(year, m - 1, day, hour, Math.floor(r() * 60));
      const len = 4 + Math.floor(r() * 12);
      for (let k = 0; k < len; k++) {
        let song = pickSong(notNow);
        if (m <= 5 && r() < 0.12) song = ghost;                    // ghosted later
        if (m >= 11 && (m === 12 || day >= 16) && r() < 0.3) song = winter; // after Wrapped
        if (r() < 0.04) song = skippy;
        t = play(song, t, song === skippy ? r() < 0.85 : r() < 0.06);
        t = new Date(t.getTime() + Math.floor(r() * 20_000));
      }
    }
    if (r() < 0.9) play(comfort, new Date(year, m - 1, day, 8, Math.floor(r() * 50))); // most mornings
  }

  // Obsession day: one song on repeat
  let t = new Date(year, 7, 9, 13, 5);
  for (let k = 0; k < 41; k++) t = new Date(play(obsess, t).getTime() + 3_000);

  // Longest session: an all-nighter that ends on one song
  t = new Date(year, 9, 3, 21, 40);
  for (let k = 0; k < 104; k++) t = new Date(play(k === 103 ? closer : pickSong(notNow), t).getTime() + 5_000);

  history.sort((a, b) => a.endTime.localeCompare(b.endTime));

  const searches = [
    ...Array(6).fill('rain sounds for studying'), ...Array(3).fill('that song from the soldering video'),
    'heart on a bread', 'kitty kernel', 'lavender ohm', 'sugar res', 'lofi for 3d printing', 'honey circuit',
  ].map((q, i) => ({ platform: 'IPHONE', searchTime: new Date(Date.UTC(year, i % 11, 3 + i, 18, i)).toISOString() + '[UTC]', searchQuery: q, searchInteractionURIs: [] }));

  const unplayedSaves = [
    { artist: 'Velcro Choir', album: 'Gym Era', track: 'Tax Season Anthem' },
    { artist: 'Velcro Choir', album: 'Gym Era', track: 'Deadlift Ballad' },
    { artist: 'Protein Shake Club', album: 'Reps', track: 'Leg Day' },
    { artist: 'Protein Shake Club', album: 'Reps', track: 'Cooldown' },
  ];
  const library = {
    tracks: [...all.slice(0, 22).map((s) => ({ artist: s.artist, album: 'Singles', track: s.track, uri: '' })), ...unplayedSaves.map((s) => ({ ...s, uri: '' }))],
    albums: [], shows: [], episodes: [], bannedTracks: [{ artist: 'Soft Launch', album: 'Beta', track: 'Hotfix', uri: '' }], artists: [], bannedArtists: [], other: [],
  };

  const item = (s) => ({ track: { trackName: s.track, artistName: s.artist, albumName: 'Singles', trackUri: '' }, episode: null, audiobook: null, localTrack: null, addedDate: `${year}-01-05` });
  const playlists = { playlists: [
    { name: 'solder & chill', lastModifiedDate: `${year}-11-30`, collaborators: [], items: all.slice(0, 14).map(item), description: null, numberOfFollowers: 0 },
    { name: 'gym era (lol)', lastModifiedDate: `${year}-01-09`, collaborators: [], items: [...unplayedSaves, ...unplayedSaves, ...all.slice(30, 32)].map(item), description: null, numberOfFollowers: 0 },
    { name: 'car', lastModifiedDate: `${year}-06-02`, collaborators: [], items: all.slice(4, 12).map(item), description: null, numberOfFollowers: 0 },
  ] };

  const inferences = { inferences: [
    '1P_Custom_Night Owl Listeners', '3P_Custom_DIY Enthusiasts_US', '3P_Neustar_Frozen Waffle Buyers_30Jan2026_US',
    '3P_Cat Owners_US', '1P_Custom_Wrapped_Eligible', '3P_College Students_US_DEPRECATED', '3P_Custom_Craft Supply Shoppers_06July2026_US',
    'd7fa11e7-9867-4e0b-af47-8fe83d76295c', '3P_Boba Tea Drinkers_US',
  ] };

  const marquee = [{ artistName: 'Sugar Resistor', segment: 'Super Listeners' }, { artistName: 'Glass Peach', segment: 'Previously Active Listeners' }];

  const J = (x) => JSON.stringify(x);
  return {
    'StreamingHistory_music_0.json': J(history),
    'SearchQueries.json': '\uFEFF' + J(searches), // BOM on purpose: real files have one sometimes
    'YourLibrary.json': J(library),
    'Playlist1.json': J(playlists),
    'Inferences.json': '\uFEFF' + J(inferences),
    'Marquee.json': J(marquee),
    'Userdata.json': J({ note: 'never read' }),
  };
}
