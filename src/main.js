import { computeStats } from './stats.js';
import { loadFiles, emptyData, addFile } from './load.js';
import { sampleFiles } from './sample.js';
import { buildReceipt, linesHtml, toText } from './receipt.js';
import * as sfx from './sound.js';
import { report, watchErrors } from './report.js';

watchErrors();

const $ = (id) => document.getElementById(id);
const E = {
  file: $('file'), drop: $('drop'), status: $('status'), price: $('price'), price2: $('price2'), slow: $('slow'), sound: $('sound'),
  sZip: $('s-zip'), sPrice: $('s-price'), sDone: $('s-done'), readLine: $('read-line'), priceQ: $('price-q'), doneH: $('done-h'), doneStatus: $('done-status'),
  again: $('again'), copy: $('copy'), restart: $('restart'), settings: $('settings'), tag: $('tag'),
  ticket: $('ticket'), printer: $('printer'), feed: $('feed'), rhead: $('rhead'), secs: $('secs'), rfoot: $('rfoot'),
  view: $('view'), slip: $('slip'), slipH: $('slip-h'), slipSum: $('slip-sum'), slipDet: $('slip-det'), backbar: $('backbar'), back: $('back'),
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const soundOn = () => E.sound.checked;
// The time zone comes from the device; nobody has to pick it.
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

let data = null, pending = null, isSample = false, rc = null, openId = null, price = '';
const torn = new Set();

const extrasOf = (d) => ({ searches: d.searches, library: d.library, banned: d.banned, playlists: d.playlists, inferences: d.inferences, marquee: d.marquee });
const setStatus = (el, text, err = false) => { el.textContent = text; el.classList.toggle('err', err); };
const service = (d) => (d?.source === 'apple' ? 'Apple Music' : 'Spotify');

// ---- the three opening screens: zip, price, then the printed receipt
function screen(name) {
  for (const [k, el] of [['zip', E.sZip], ['price', E.sPrice], ['done', E.sDone]]) el.hidden = k !== name;
  if (name === 'price') E.price.focus({ preventScroll: true });
}

// ---- drawing the receipt
const TILT = [-1.8, 1.4, -1.1, 2, -1.5, 1.2];
function render({ print = false, sound = false } = {}) {
  const stats = computeStats(data.streams, extrasOf(data), { tz: TZ, price });
  if (!stats) { screen('zip'); setStatus(E.status, "Couldn't find any plays in those files.", true); return; }
  rc = buildReceipt(stats, { sample: isSample, source: data.source || 'spotify' });
  for (const id of [...torn]) if (!rc.sections.some((s) => s.id === id)) torn.delete(id);
  E.rhead.innerHTML = linesHtml(rc.head);
  E.secs.innerHTML = rc.sections.map((s, i) => `
    <section class="seg r-sec${torn.has(s.id) ? ' torn' : ''}" id="sec-${s.id}" data-id="${s.id}" style="--rot:${TILT[i % TILT.length]}deg;--dx:calc(${i % 2 ? -1 : 1} * clamp(6px, 2.4vw, 22px))">
      <h3 class="r-h"><button class="r-open" type="button" aria-haspopup="dialog" aria-controls="view">${esc(s.title)}<span class="more">More</span></button></h3>
      ${linesHtml(s.lines)}
    </section>`).join('');
  E.rfoot.innerHTML = linesHtml(rc.foot);
  E.feed.classList.remove('idle'); E.printer.classList.remove('idle');
  E.tag.hidden = !isSample;
  edges();
  if (openId) fillSlip(openId);
  if (print) printOut(sound);
}

function clearReceipt() {
  stopPrint(); torn.clear(); rc = null;
  E.rhead.innerHTML = E.secs.innerHTML = E.rfoot.innerHTML = '';
  E.feed.classList.add('idle'); E.printer.classList.add('idle'); E.tag.hidden = true;
}

// A torn piece gets jagged edges, and so do the pieces either side of the gap it left.
function edges() {
  const segs = [...E.feed.querySelectorAll('.seg')];
  segs.forEach((el, i) => {
    const t = el.classList.contains('torn');
    const before = segs[i - 1]?.classList.contains('torn'), after = segs[i + 1]?.classList.contains('torn');
    el.classList.toggle('zt', t || before); // the top of the strip is still in the printer
    el.classList.toggle('zb', i === segs.length - 1 || t || after);
  });
}

// The printer: the paper feeds out of the slot one line-height at a time, the light blinks,
// and the page follows the paper down while the printer is on screen.
let raf = 0, following = false, autoY = -1;
// Scrolling up while it prints lets go of the paper; printing carries on.
const letGo = () => { if (E.feed.classList.contains('printing')) following = false; };
addEventListener('wheel', (e) => { if (e.deltaY < 0) letGo(); }, { passive: true });
let touchY = null;
addEventListener('touchstart', (e) => { touchY = e.touches[0]?.clientY ?? null; }, { passive: true });
addEventListener('touchmove', (e) => { const y = e.touches[0]?.clientY; if (touchY !== null && y - touchY > 6) letGo(); touchY = y; }, { passive: true });
addEventListener('keydown', (e) => { if (['ArrowUp', 'PageUp', 'Home'].includes(e.key) || (e.key === ' ' && e.shiftKey)) letGo(); });
// Any upward scroll the printer didn't make lets go too (scrollbar drags, momentum).
// Scrolling back DOWN until the paper's edge is on screen picks it up again.
let lastY = scrollY;
addEventListener('scroll', () => {
  const y = scrollY, down = y > lastY; lastY = y;
  if (!E.feed.classList.contains('printing')) return;
  if (following && autoY >= 0 && y < autoY - 8) { following = false; return; }
  if (!following && down && E.feed.getBoundingClientRect().bottom < innerHeight + 30) following = true;
}, { passive: true });
function stopPrint() {
  cancelAnimationFrame(raf);
  E.printer.classList.remove('on'); E.feed.classList.remove('printing'); E.feed.style.height = '';
  following = false; autoY = -1;
}
function printOut(sound) {
  stopPrint();
  if (reduced()) return;
  const full = E.feed.scrollHeight;
  const pxPerSec = E.slow.checked ? 110 : 340;
  const step = 18;
  const total = (full / pxPerSec) * 1000;
  if (sound && soundOn()) {
    const ticks = []; for (let t = 0; t < total; t += (step * 3 / pxPerSec) * 1000) ticks.push(t);
    sfx.printRun(total + 120, ticks);
  }
  E.feed.classList.add('printing'); E.feed.style.height = '0px';
  E.printer.classList.add('on');
  const r = E.printer.getBoundingClientRect();
  following = r.top < innerHeight && r.bottom > 0;
  let shown = 0, carry = 0, last = performance.now();
  const tick = (now) => {
    carry += ((now - last) / 1000) * pxPerSec; last = now;
    while (carry >= step) { shown += step; carry -= step; }
    shown = Math.min(shown, full);
    E.feed.style.height = shown + 'px';
    const bottom = E.feed.getBoundingClientRect().bottom;
    if (following && !openId && bottom > innerHeight - 24) {
      autoY = scrollY + (bottom - innerHeight + 24);
      scrollTo(0, autoY);
    }
    if (shown < full) raf = requestAnimationFrame(tick); else stopPrint();
  };
  raf = requestAnimationFrame(tick);
}

function printNow() {
  screen('done');
  E.doneH.textContent = isSample ? 'A sample receipt' : 'Your receipt';
  setStatus(E.doneStatus, isSample
    ? 'From a made-up listener. Tap any section to tear it off.'
    : `From your ${service(data)} data, in your time zone (${TZ.replace(/_/g, ' ')}). Tap any section to tear it off.`);
  E.price2.value = price;
  torn.clear();
  E.printer.scrollIntoView({ behavior: 'auto', block: 'start' });
  render({ print: true, sound: true });
}

// ---- tearing a section off and opening its slip
function fillSlip(id) {
  const s = rc?.sections.find((x) => x.id === id);
  if (!s) return close(true);
  E.slipH.textContent = s.title;
  E.slipSum.innerHTML = linesHtml(s.lines);
  E.slipDet.innerHTML = s.detail.length ? linesHtml(s.detail) : '<p class="r-note">Nothing more to add for this one.</p>';
}

function open(id) {
  const el = $('sec-' + id);
  if (!el || openId) return;
  if (E.feed.classList.contains('printing')) stopPrint();
  if (torn.has(id) || reduced()) {
    torn.add(id); el.classList.add('torn'); edges();
    if (soundOn()) sfx.swish();
    show(id, el);
    return;
  }
  // tug, rip, then lift the piece out
  if (soundOn()) sfx.tear();
  el.classList.add('tearing');
  setTimeout(() => {
    el.classList.remove('tearing');
    torn.add(id); el.classList.add('torn'); edges();
    setTimeout(() => show(id, el), 380);
  }, 300);
}

function show(id, el) {
  openId = id;
  fillSlip(id);
  E.view.hidden = false; E.backbar.hidden = false;
  E.view.scrollTop = 0;
  document.documentElement.classList.add('locked');
  requestAnimationFrame(() => E.view.classList.add('on'));
  fly(el, E.slip, false);
  E.slip.focus({ preventScroll: true });
}

function close(instant = false) {
  if (!openId) return;
  const el = $('sec-' + openId);
  openId = null;
  E.view.classList.remove('on');
  if (soundOn() && !instant) sfx.swish();
  const done = () => {
    E.view.hidden = true; E.backbar.hidden = true;
    document.documentElement.classList.remove('locked');
    el?.querySelector('.r-open')?.focus({ preventScroll: true });
  };
  if (instant || reduced() || !el) return done();
  fly(el, E.slip, true).then(done);
}

// Move the slip between the torn piece's spot on the receipt and its open spot.
function fly(fromEl, slip, back) {
  if (reduced()) return Promise.resolve();
  const a = fromEl.getBoundingClientRect(), b = slip.getBoundingClientRect();
  const rot = getComputedStyle(fromEl).getPropertyValue('--rot').trim() || '0deg';
  const piece = `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${Math.min(a.height / b.height, 1)}) rotate(${rot})`;
  const frames = [{ transform: piece, opacity: 0.6 }, { transform: 'none', opacity: 1 }];
  const anim = slip.animate(back ? frames.reverse() : frames, { duration: back ? 380 : 520, easing: 'cubic-bezier(.16,1,.3,1)', fill: back ? 'forwards' : 'none' });
  return anim.finished.then(() => { if (back) anim.cancel(); }).catch(() => {});
}

E.secs.addEventListener('click', (e) => {
  const sec = e.target.closest('.r-sec');
  if (sec) open(sec.dataset.id);
});
E.back.addEventListener('click', () => close());
E.view.addEventListener('click', (e) => { if (e.target === E.view) close(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && openId) close(); });

// ---- step 1: the zip
async function useFiles(files) {
  if (!files?.length) return;
  try {
    setStatus(E.status, 'Reading…');
    const out = await loadFiles([...files], (t) => setStatus(E.status, t));
    if (!out.streams.length) {
      report({ kind: 'format', error: { name: out.read.length ? 'NoListeningHistory' : 'NotADataDownload' }, layout: out.layout, step: 'read' });
      setStatus(E.status, out.read.length
        ? `Read ${out.read.length} files but found no listening history. Spotify zips need a StreamingHistory file; Apple's need Apple Music Play Activity.csv.`
        : "That doesn't look like a Spotify or Apple Music data download. Drop the whole zip from the email.", true);
      return;
    }
    pending = out;
    setStatus(E.status, '');
    E.priceQ.textContent = `What do you pay for ${out.source === 'apple' ? 'Apple Music' : 'Spotify Premium'} a month?`;
    E.readLine.textContent = `Read ${out.read.length} file${out.read.length === 1 ? '' : 's'} from your ${service(out)} data, ${out.streams.length.toLocaleString('en-US')} plays. Everything else was skipped unread.`;
    screen('price');
  } catch (e) {
    report({ kind: 'load', error: e, layout: e?.layout, step: e?.step || 'read' });
    setStatus(E.status, "Couldn't read that: " + (e?.message || e), true);
  }
}

E.file.addEventListener('change', () => { useFiles(E.file.files); E.file.value = ''; });
E.drop.addEventListener('pointerdown', () => sfx.prime());
for (const ev of ['dragenter', 'dragover']) addEventListener(ev, (e) => { e.preventDefault(); E.drop.classList.add('over'); });
for (const ev of ['dragleave', 'drop']) addEventListener(ev, (e) => { e.preventDefault(); if (ev === 'drop' || !e.relatedTarget) E.drop.classList.remove('over'); });
addEventListener('drop', (e) => { sfx.prime(); screen('zip'); useFiles(e.dataTransfer?.files); });

// ---- step 2: the price, or skip
const cleanPrice = (v) => { const n = Number(v); return n > 0 ? String(Math.round(n * 100) / 100) : ''; };
E.sPrice.addEventListener('submit', (e) => {
  e.preventDefault();
  price = cleanPrice(E.price.value);
  data = pending; isSample = false; printNow();
});
$('skip').addEventListener('click', () => { price = ''; data = pending; isSample = false; printNow(); });

// ---- a sample, for anyone without their data yet
$('try').addEventListener('click', () => {
  sfx.prime();
  const out = emptyData();
  for (const [name, text] of Object.entries(sampleFiles())) addFile(out, name, text);
  data = out; isSample = true; price = '11.99';
  printNow();
});

// ---- step 3: the printed receipt
E.again.addEventListener('click', () => { torn.clear(); render({ print: true, sound: true }); });
E.restart.addEventListener('click', () => {
  clearReceipt(); data = pending = null; isSample = false; price = ''; E.price.value = '';
  screen('zip'); E.ticket.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
});
E.copy.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(toText(rc)); setStatus(E.doneStatus, 'Receipt copied as text.'); }
  catch { setStatus(E.doneStatus, "Couldn't copy here. Select the receipt and copy it instead.", true); }
});
document.querySelector('.settings-toggle').addEventListener('toggle', (e) => { E.settings.hidden = !e.target.open; });
E.price2.addEventListener('input', () => { price = cleanPrice(E.price2.value); if (data) render(); });
E.sound.addEventListener('change', () => { if (!soundOn()) sfx.stop(); });

// ---- how it works: sideways row with arrows and a progress bar
const row = $('row'), fill = $('barfill');
const step = () => (row.querySelector('.step')?.offsetWidth || 280) + 24;
$('prev')?.addEventListener('click', () => row.scrollBy({ left: -step(), behavior: 'smooth' }));
$('next')?.addEventListener('click', () => row.scrollBy({ left: step(), behavior: 'smooth' }));
const progress = () => { if (!fill) return; const max = row.scrollWidth - row.clientWidth; fill.style.width = (max > 0 ? 18 + (row.scrollLeft / max) * 82 : 100) + '%'; };
row.addEventListener('scroll', progress, { passive: true });
addEventListener('resize', progress);
row.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') row.scrollBy({ left: step(), behavior: 'smooth' }); if (e.key === 'ArrowLeft') row.scrollBy({ left: -step(), behavior: 'smooth' }); });
progress();

// ---- header: one tone darker once the page scrolls
const top = document.querySelector('.top');
const onScroll = () => top?.classList.toggle('scrolled', scrollY > 8);
addEventListener('scroll', onScroll, { passive: true }); onScroll();

// ---- sections rise into place once, as they arrive
const risers = document.querySelectorAll('.how-head, #row, .card, .faq > div, .faq .pics, .back .halves');
if ('IntersectionObserver' in window && !reduced()) {
  const io = new IntersectionObserver((es) => es.forEach((x) => { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } }), { rootMargin: '0px 0px -10% 0px' });
  risers.forEach((el) => { el.classList.add('rise'); io.observe(el); });
}

// Buttons elsewhere on the page bring you back to step 1 and open the file picker.
for (const id of ['pick', 'pick2']) $(id)?.addEventListener('click', () => {
  sfx.prime(); screen('zip');
  E.ticket.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
  E.file.click();
});

clearReceipt();
screen('zip');
