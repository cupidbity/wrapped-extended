// Checks a real data download against what the page expects, without printing any of your data.
// It lists file names and their field / column NAMES only: no songs, times, searches or values.
//
//   node scripts/inspect-download.mjs ~/Downloads/my_spotify_data.zip
//
// Paste the output into the chat if something doesn't match.
import { readFile } from 'node:fs/promises';
import '../src/vendor/jszip.min.js'; // UMD build: sets a global
const JSZip = globalThis.JSZip;
import { kindOf } from '../src/load.js';

const path = process.argv[2];
if (!path) { console.log('usage: node scripts/inspect-download.mjs <your-download.zip>'); process.exit(1); }

const shape = (v) => (Array.isArray(v) ? (v.length && typeof v[0] === 'object' ? Object.keys(v[0]) : `list of ${v.length}`) : v && typeof v === 'object' ? Object.keys(v) : typeof v);

async function walk(zip, depth) {
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    const kind = kindOf(name);
    if (/\.zip$/i.test(name) && depth < 2) { console.log(`${name}  (zip inside the zip, opening)`); await walk(await JSZip.loadAsync(await entry.async('uint8array')), depth + 1); continue; }
    if (!kind) { console.log(`skipped  ${name}`); continue; }
    const text = (await entry.async('string')).replace(/^\uFEFF/, '');
    let fields;
    if (kind === 'apple') fields = text.split(/\r?\n/, 1)[0].split(',').map((h) => h.replace(/^"|"$/g, '').trim());
    else { try { fields = shape(JSON.parse(text)); } catch { fields = 'could not parse as JSON'; } }
    console.log(`READ     ${name}  [${kind}]\n         fields: ${Array.isArray(fields) ? fields.join(', ') : fields}`);
  }
}

await walk(await JSZip.loadAsync(await readFile(path)), 0);
