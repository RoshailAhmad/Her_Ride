import { createStage, FRAMES, PAINTS } from './stage.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const root = document.documentElement, canvas = $('#stage'), scenes = $$('[data-scene]');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), smooth = (t) => t * t * (3 - 2 * t);
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => `rgb(${rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t)).join(' ')})`;
let stage, centres = [];
root.classList.add('js');

const measure = () => { centres = scenes.map((s) => { const r = s.getBoundingClientRect(); return r.top + scrollY + r.height / 2; }); };
function update() {
  const mid = scrollY + innerHeight / 2;
  let i = centres.findIndex((c) => c > mid); i = i < 0 ? centres.length - 1 : Math.max(1, i);
  const raw = clamp((mid - centres[i - 1]) / (centres[i] - centres[i - 1]), 0, 1);
  const a = FRAMES[scenes[i - 1].dataset.scene], b = FRAMES[scenes[i].dataset.scene];
  // Hold each scene for a moment, then travel to the next. With reduced motion, cut instead of travelling.
  const k = calm.matches ? Math.round(raw) : smooth(clamp((raw - .14) / .72, 0, 1));
  stage?.to(a, b, k);
  const c = smooth(clamp((raw - .4) / .2, 0, 1)), bg = mix(a.bg, b.bg, c), dark = a.night + (b.night - a.night) * c > .4;
  root.style.setProperty('--sky', bg); root.classList.toggle('dark', dark);
  scenes.forEach((s, n) => {
    const d = Math.abs(n === i - 1 ? raw : n === i ? 1 - raw : 1), o = n === 0 && mid < centres[0] ? 1 : clamp((.31 - d) / .1, 0, 1);
    s.style.setProperty('--show', calm.matches ? (d < .35 ? 1 : 0) : o); s.toggleAttribute('data-off', o < .05 && d >= .31);
  });
}
let queued = false;
const queue = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; update(); }); } };
addEventListener('scroll', queue, { passive: true });
addEventListener('resize', () => { measure(); queue(); });
measure(); update(); document.fonts?.ready.then(() => { measure(); update(); });

// ---- motion control ----
const motionBtn = $('#motion'); let paused = calm.matches;
const setMotion = () => { motionBtn.setAttribute('aria-pressed', paused); $('span', motionBtn).textContent = paused ? 'Play motion' : 'Pause motion'; paused || document.hidden ? stage?.pause() : stage?.play(); };
motionBtn.addEventListener('click', () => { paused = !paused; setMotion(); });
document.addEventListener('visibilitychange', setMotion);

// ---- drag the car with a mouse ----
let from = null; const hero = $('.hero');
for (const el of [hero, $('.yours')]) el.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && !e.target.closest('a,button,label,input')) { from = e.clientX; e.preventDefault(); root.classList.add('dragging'); } });
addEventListener('pointermove', (e) => { if (from !== null) stage?.drag((from - e.clientX) * .35); });
addEventListener('pointerup', () => { from = null; root.classList.remove('dragging'); stage?.drag(0); });

// ---- paint ----
$('#paints').addEventListener('change', (e) => { stage?.paint(e.target.value); $('#paintName').textContent = PAINTS[e.target.value].label; });

// ---- fare check, using the same endpoint as the app ----
const form = $('#fare'), out = $('#fareOut'), [pick, drop] = [$('#from'), $('#to')];
fetch('/api/places').then((r) => r.json()).then(({ places }) => {
  for (const p of places) for (const s of [pick, drop]) s.add(new Option(p.name, p.id));
  const set = (s, n) => { s.value = places.find((p) => p.name === n)?.id ?? ''; };
  set(pick, 'FAST-NUCES'); set(drop, 'Centaurus Mall'); check();
}).catch(() => { out.textContent = 'Fares can\u2019t load right now. Please refresh the page.'; });
async function check() {
  if (!pick.value || !drop.value) return;
  if (pick.value === drop.value) { out.textContent = 'Choose two different places.'; return; }
  try {
    const q = await (await fetch(`/api/quote?from=${pick.value}&to=${drop.value}`)).json();
    out.innerHTML = `<b>Rs. ${Number(q.fares.standard.fare)}</b><span>about ${Number(q.km)} km, ${Number(q.minutes)} min</span>`;
    $('#fareGo').href = `/ride?from=${pick.value}&to=${drop.value}`;
  } catch { out.textContent = 'That fare didn\u2019t load. Please try again.'; }
}
form.addEventListener('change', check);

// ---- start ----
const load = $('#load');
createStage(canvas, { still: false, onProgress: (p) => load.style.setProperty('--p', p) }).then((s) => {
  stage = s; window.__stage = s; update(); s.snap(); setMotion(); root.classList.add('ready');
}).catch((e) => { console.warn('3D is not available, showing the still image.', e); root.classList.add('no3d'); });
