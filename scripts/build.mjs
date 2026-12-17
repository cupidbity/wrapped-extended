// Production build for Vercel: one bundled, fingerprinted script instead of seven
// separate files, so each visit costs fewer CDN requests and returning visitors
// load the script from their browser cache. The unbundled src/ still runs as-is
// for local development (python3 -m http.server).
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, rm, copyFile } from 'node:fs/promises';

const JSZIP = 'jszip-3.10.1.min.js';

await rm('dist', { recursive: true, force: true });
await mkdir('dist/assets', { recursive: true });

const out = await build({
  entryPoints: ['src/main.js'], bundle: true, format: 'esm', minify: true,
  target: 'es2022', write: false, legalComments: 'none',
  // a source map, so error reports (file:line in the bundle) can be traced back to src/ by `npm run errors`
  sourcemap: 'external', outfile: 'dist/assets/app.js', sourcesContent: false,
});
let code = out.outputFiles.find((f) => f.path.endsWith('.js')).text;
const map = out.outputFiles.find((f) => f.path.endsWith('.map')).text;

// The zip reader loads only when someone drops a zip. Give it a versioned name so it can be cached for good.
if (!code.includes('./vendor/jszip.min.js')) throw new Error('zip reader path not found in bundle');
code = code.replace('./vendor/jszip.min.js', `./${JSZIP}`);

const hash = createHash('sha256').update(code).digest('hex').slice(0, 10);
const app = `app-${hash}.js`;
await writeFile(`dist/assets/${app}`, code);
await writeFile(`dist/assets/${app}.map`, map);
await copyFile('src/vendor/jszip.min.js', `dist/assets/${JSZIP}`);
await copyFile('favicon.svg', 'dist/favicon.svg');

const tag = '<script type="module" src="src/main.js"></script>';
const html = await readFile('index.html', 'utf8');
if (!html.includes(tag)) throw new Error('script tag not found in index.html');
await writeFile('dist/index.html', html.replace(tag, `<script type="module" src="/assets/${app}"></script>`));

console.log(`built dist/: index.html, assets/${app} (${(code.length / 1024).toFixed(1)} KB), assets/${JSZIP}, favicon.svg`);
