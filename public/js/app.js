import { html, $, $$, api, toast, field, onSubmit, act, rs, when, time, initials, confirmBox, ApiError } from './ui.js';
import { createMap } from './map.js';

const main = $('#main'), bar = $('#bar');
let user = null, demo = false, leave = [];
const HOME = { passenger: '/ride', driver: '/drive', admin: '/admin' };
const NAV = { passenger: [['/ride', 'Ride'], ['/drivers', 'Drivers'], ['/history', 'History']], driver: [['/drive', 'Drive'], ['/history', 'History']], admin: [['/admin', 'Review']] };
const LOGO = html`<a class="brand" href="/" data-full aria-label="Ride Her Way, home page"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 28C5 20 3 14.5 3 11a6.5 6.5 0 0 1 13-1.5A6.5 6.5 0 0 1 29 11c0 3.5-2 9-13 17Z"/></svg><span>Ride Her Way</span></a>`;
const star = html`<svg class="star" viewBox="0 0 20 20" aria-hidden="true"><path d="m10 1.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L1.6 7.7l5.8-.8z"/></svg>`;
const rating = (r, n) => (r ? html`<span class="rate">${star}<span class="sr">Rated </span>${r.toFixed(1)}${n !== undefined && html` <small>(${n})</small>`}</span>` : html`<span class="rate new">New driver</span>`);
const face = (n) => html`<span class="face" aria-hidden="true">${initials(n)}</span>`;

const routes = [
  [/^\/login$/, login], [/^\/join$/, join], [/^\/ride$/, ride, 'passenger'], [/^\/drivers$/, drivers, 'passenger'], [/^\/history$/, history_, 'passenger', 'driver'],
  [/^\/drive$/, drive, 'driver'], [/^\/admin$/, admin, 'admin'], [/^\/track\/([\w-]+)$/, track],
];
async function go(url, replace) { history[replace ? 'replaceState' : 'pushState'](null, '', url); await render(true); }
async function render(focus) {
  leave.forEach((f) => f()); leave = [];
  const r = routes.find(([re]) => re.test(location.pathname)); if (!r) return location.assign('/');
  const [re, view, ...roles] = r;
  if (roles.length && !user) return go(`/login?next=${encodeURIComponent(location.pathname + location.search)}`, true);
  if (roles.length && !roles.includes(user.role)) { toast('That page is for a different kind of account.'); return go(HOME[user.role], true); }
  if (user && (view === login || view === join)) return go(HOME[user.role], true);
  drawBar(); main.className = ''; main.innerHTML = '';
  try { await view(...location.pathname.match(re).slice(1)); } catch (e) {
    if (e.status === 401) { user = null; return go('/login', true); }
    console.warn(e); main.innerHTML = html`<div class="page"><h1>This page didn’t load</h1><p>${e instanceof ApiError ? e.message : 'Something went wrong.'}</p><button class="btn" id="again">Try again</button></div>`; $('#again').onclick = () => render(true);
  }
  if (focus) { scrollTo(0, 0); main.focus({ preventScroll: true }); }
}
function drawBar() {
  bar.innerHTML = html`${LOGO}${user ? html`<nav aria-label="Main">${NAV[user.role].map(([h, l]) => html`<a href="${h}" ${location.pathname === h ? html`aria-current="page"` : ''}>${l}</a>`)}</nav><button class="link" id="out">Sign out</button>` : html`<nav aria-label="Main"><a href="/login">Sign in</a></nav>`}`;
  act($('#out'), async () => { await api('POST', '/logout'); user = null; location.assign('/'); });
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="/"]'); if (!a || a.hasAttribute('data-full') || e.metaKey || e.ctrlKey || e.shiftKey || a.target) return;
  e.preventDefault(); go(a.getAttribute('href'));
});
$('#skip').onclick = () => main.focus();
addEventListener('popstate', () => render(true));
const title = (t) => { document.title = `${t}: Ride Her Way`; };
// Live updates: refresh when the server says something changed, and every 30 s in case the connection drops.
function live(url, fn) {
  const es = new EventSource('/api' + url); let busy = false, again = false;
  const run = async () => { if (busy) { again = true; return; } busy = true; try { await fn(); } catch (e) { console.warn(e); } busy = false; if (again) { again = false; run(); } };
  es.addEventListener('update', run); const t = setInterval(run, 30000);
  leave.push(() => { es.close(); clearInterval(t); }); return run;
}

// ---------------- sign in and sign up ----------------
function door(inner) {
  main.className = 'door';
  main.innerHTML = html`<div class="show" aria-hidden="true"><canvas></canvas></div><div class="panel">${inner}</div>`;
  const c = $('canvas'); if (matchMedia('(min-width:900px)').matches) import('./3d/app-stage.js').then((m) => m.mount(c)).then(() => c.classList.add('on')).catch(() => {});
}
const enter = async (role) => {
  user = (await api('GET', '/me')).user; const next = new URLSearchParams(location.search).get('next');
  await go(next && /^\/(?!\/)/.test(next) && role === 'passenger' ? next : HOME[role], true);
};
async function login() {
  title('Sign in');
  door(html`<h1>Welcome back</h1><form id="f">${field('email', 'Email', { type: 'email', attrs: 'autocomplete="email" required' })}${field('password', 'Password', { type: 'password', attrs: 'autocomplete="current-password" required' })}<p class="form-err err" role="alert"></p><button class="btn wide" type="submit">Sign in</button></form>
    <p>New here? <a href="/join${location.search}">Create an account</a></p>
    ${demo && html`<div class="demo"><h2>Try a demo account</h2><p>These only exist on your own computer.</p><div class="row">${[['rider@demo.pk', 'Passenger'], ['sarah@demo.pk', 'Driver'], ['admin@demo.pk', 'Review team']].map(([e, l]) => html`<button class="chip" type="button" data-mail="${e}">${l}</button>`)}</div></div>`}`);
  onSubmit($('#f'), async (d) => { const r = await api('POST', '/login', d); await enter(r.role); });
  $$('[data-mail]').forEach((b) => act(b, async () => { const r = await api('POST', '/login', { email: b.dataset.mail, password: 'pinkcity123' }); await enter(r.role); }));
}
async function join() {
  title('Create an account'); const drv = new URLSearchParams(location.search).get('role') === 'driver';
  door(html`<h1>Join Ride Her Way</h1><form id="f">
    <fieldset class="seg"><legend>I want to</legend><label><input type="radio" name="role" value="passenger" ${drv ? '' : 'checked'}><span>Ride</span></label><label><input type="radio" name="role" value="driver" ${drv ? 'checked' : ''}><span>Drive</span></label></fieldset>
    ${field('name', 'Full name', { attrs: 'autocomplete="name"' })}${field('email', 'Email', { type: 'email', attrs: 'autocomplete="email"' })}${field('phone', 'Phone', { type: 'tel', hint: 'Shared with your driver or passenger only during a ride.', attrs: 'autocomplete="tel"' })}${field('password', 'Password', { type: 'password', hint: 'At least 10 characters.', attrs: 'autocomplete="new-password"' })}
    <p class="form-err err" role="alert"></p><button class="btn wide" type="submit">Create account</button></form><p>Already have an account? <a href="/login">Sign in</a></p>`);
  onSubmit($('#f'), async (d) => { const r = await api('POST', '/signup', d); await enter(r.role); });
}

// ---------------- passenger: book and follow a ride ----------------
const SAY = {
  requested: ['Finding your driver', 'We’re asking drivers near you. This page updates by itself.'],
  accepted: ['She’s on her way', 'Check her name, car and plate before you get in.'],
  arrived: ['She’s here', 'Match the plate, then give her your PIN to start.'],
  ongoing: ['On your way', 'Your live link is ready to share.'],
  completed: ['You’ve arrived', 'How was your ride?'],
};
const STEPS = [['requested', 'Asked'], ['accepted', 'On her way'], ['arrived', 'Here'], ['ongoing', 'Riding'], ['completed', 'Arrived']];
const steps = (s) => { const n = STEPS.findIndex(([k]) => k === s); return html`<ol class="steps">${STEPS.map(([, l], i) => html`<li class="${i < n ? 'done' : i === n ? 'now' : ''}" ${i === n ? html`aria-current="step"` : ''}><i></i>${l}</li>`)}</ol>`; };
const trip = (r) => html`<dl class="trip"><div><dt>From</dt><dd>${r.pickup}</dd></div><div><dt>To</dt><dd>${r.dropoff}</dd></div></dl>`;
const split = () => { main.className = 'split'; main.innerHTML = html`<h1 class="sr" id="vh"></h1><section class="side" id="side"></section><div class="map" id="map" role="region" aria-label="Map"></div>`; const m = createMap($('#map')); leave.push(() => m.remove()); return m; };
const at = (r) => ({ from: [r.plat, r.plng], to: [r.dlat, r.dlng], car: r.lat && ['accepted', 'arrived', 'ongoing'].includes(r.status) ? [r.lat, r.lng] : null });

async function ride() {
  title('Book a ride'); const map = split(), side = $('#side'); $('#vh').textContent = 'Your ride';
  const { places } = await api('GET', '/places'); const q0 = new URLSearchParams(location.search); let sig = null, skipped = null;
  const paint = async () => {
    let { ride: r } = await api('GET', '/rides/current'); if (r?.id === skipped) r = null;
    const s = r ? [r.id, r.status, r.sos, r.favourite].join() : 'book';
    if (r) map.show(at(r));
    if (s === sig) return; const moved = sig !== null; sig = s; side.classList.toggle('live', !!r);
    r ? onRide(r) : book(); if (moved) { $('h2', side)?.focus(); }
  };
  const refresh = live('/stream', paint);

  function book() {
    const opts = (sel) => html`<option value="">Choose a place</option>${places.map((p) => html`<option value="${p.id}" ${String(p.id) === sel ? 'selected' : ''}>${p.name}, ${p.area}</option>`)}`;
    side.innerHTML = html`<h2 tabindex="-1">Where to?</h2><form id="f"><div class="field"><label for="pickup">Pick me up at</label><select id="pickup" name="pickup" aria-describedby="pickup-err">${opts(q0.get('from'))}</select><p class="err" id="pickup-err"></p></div>
      <div class="field"><label for="dropoff">Take me to</label><select id="dropoff" name="dropoff" aria-describedby="dropoff-err">${opts(q0.get('to'))}</select><p class="err" id="dropoff-err"></p></div>
      <fieldset class="types" id="types" hidden><legend>Choose your ride</legend><div id="tlist"></div></fieldset><p class="form-err err" role="alert"></p><p class="sr" id="say" role="status"></p><button class="btn wide" type="submit">Request a ride</button></form>
      <details class="contact"><summary>Emergency contact${user.contact_name ? html`: ${user.contact_name}` : ''}</summary><form id="c"><p class="hint">We put her number on your SOS screen, ready to message.</p>${field('name', 'Name', { value: user.contact_name ?? '' })}${field('phone', 'Phone', { type: 'tel', value: user.contact_phone ?? '' })}<button class="btn ghost" type="submit">Save contact</button></form></details>`;
    const f = $('#f'), P = (v) => places.find((p) => p.id === Number(v)); let n = 0;
    const quote = async () => {
      const a = P(f.pickup.value), b = P(f.dropoff.value), my = ++n, was = f.elements.type?.value ?? 'standard';
      map.show({ from: a && [a.lat, a.lng], to: b && [b.lat, b.lng] });
      if (!a || !b || a === b) { $('#types').hidden = true; return; }
      const q = await api('GET', `/quote?from=${a.id}&to=${b.id}`); if (my !== n || !f.isConnected) return;
      $('#tlist').innerHTML = html`${Object.entries(q.fares).map(([k, t]) => html`<label><input type="radio" name="type" value="${k}" ${k === was ? 'checked' : ''}><span><b>${t.label}</b><small>Up to ${t.seats} passengers</small></span><strong>${rs(t.fare)}</strong></label>`)}<p class="hint">About ${q.km} km and ${q.minutes} minutes. Pay your driver in cash.</p>`;
      $('#types').hidden = false; $('#say').textContent = `Fares from ${rs(q.fares.standard.fare)}.`;
    };
    f.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT') quote().catch((x) => toast(x.message)); }); quote().catch(() => {});
    onSubmit(f, async (d) => { await api('POST', '/rides', { pickup: d.pickup ? Number(d.pickup) : null, dropoff: d.dropoff ? Number(d.dropoff) : null, type: d.type ?? 'standard' }); await refresh(); });
    onSubmit($('#c'), async (d) => { await api('PUT', '/me/contact', d); user.contact_name = d.name; user.contact_phone = d.phone; $('.contact summary').textContent = `Emergency contact: ${d.name}`; $('.contact').open = false; toast('Emergency contact saved.'); });
  }
  function onRide(r) {
    const [h, p] = SAY[r.status], link = `${location.origin}/track/${r.share_token}`, done = r.status === 'completed';
    side.innerHTML = html`<h2 tabindex="-1">${h}</h2><p>${p}</p>${steps(r.status)}
      ${r.sos && html`<p class="alarm" role="alert"><b>Your alert is with our safety team.</b> If you’re in danger, call <a href="tel:15">15</a> now.</p>`}
      ${r.driver_name && html`<div class="driver">${face(r.driver_name)}<div><b>${r.driver_name}</b><span>${r.car_color} ${r.car_model}</span>${rating(r.rating)}</div><span class="plate"><span class="sr">Number plate </span>${r.plate}</span></div>`}
      ${['accepted', 'arrived'].includes(r.status) && html`<p class="pin"><span>Your PIN</span><b aria-label="${r.pin.split('').join(' ')}">${r.pin}</b><small>Tell her only once you’ve checked the plate.</small></p>`}
      ${done ? html`<form id="rate"><fieldset class="stars"><legend class="sr">Rate your driver</legend>${[5, 4, 3, 2, 1].map((n) => html`<input type="radio" name="stars" id="s${n}" value="${n}"><label for="s${n}"><span class="sr">${n} star${n > 1 ? 's' : ''}</span>${star}</label>`)}</fieldset><p class="err" id="stars-err"></p><div class="field"><label for="comment">Anything to add? (optional)</label><textarea id="comment" name="comment" rows="2" maxlength="400"></textarea></div><p class="total">You paid <b>${rs(r.fare)}</b></p><button class="btn wide" type="submit">Send rating</button></form>`
        : html`${trip(r)}<p class="total">Fare <b>${rs(r.fare)}</b></p>`}
      <div class="row acts">${r.driver_id && html`<button class="btn ghost" id="fav" aria-pressed="${r.favourite}">${r.favourite ? 'Saved as favourite' : 'Save as favourite'}</button>`}
      ${!done && html`${r.driver_phone && html`<a class="btn ghost" href="tel:${r.driver_phone.replace(/[^+\d]/g, '')}">Call her</a>`}<button class="btn ghost" id="share">Share my ride</button>`}${done && html`<button class="btn ghost" id="skiprate">Not now</button>`}${['requested', 'accepted', 'arrived'].includes(r.status) && html`<button class="link" id="cancel">Cancel ride</button>`}</div>
      ${!done && html`<button class="sos" id="sos"><b>SOS</b><span>Get help now</span></button>`}`;
    act($('#fav'), async () => { await api(r.favourite ? 'DELETE' : 'PUT', `/favourites/${r.driver_id}`); await refresh(); });
    act($('#share'), async () => { if (navigator.share) { try { await navigator.share({ title: 'My ride', text: 'Follow my ride live', url: link }); return; } catch (e) { if (e.name === 'AbortError') return; } } try { await navigator.clipboard.writeText(link); toast('Tracking link copied. Anyone with it can follow this ride.'); } catch { prompt('Copy this tracking link', link); } });
    act($('#cancel'), async () => { if (await confirmBox('Cancel this ride?', r.driver_id ? 'Your driver has already set off.' : 'You can request another one any time.', 'Cancel ride', 'Keep ride')) { await api('POST', `/rides/${r.id}/cancel`); toast('Ride cancelled.'); await refresh(); } });
    act($('#skiprate'), async () => { skipped = r.id; await refresh(); }); $('#sos') && ($('#sos').onclick = () => sos(r, link));
    if (done) onSubmit($('#rate'), async (d) => { await api('POST', `/rides/${r.id}/rate`, { stars: Number(d.stars), comment: d.comment }); toast('Thank you. Your rating is saved.'); await refresh(); });
  }
  function sos(r, link) {
    const msg = encodeURIComponent(`I need help. Follow my ride live: ${link}` + (r.plate ? ` Driver: ${r.driver_name}, ${r.car_color} ${r.car_model}, ${r.plate}.` : '')), ph = (user.contact_phone ?? '').replace(/[^+\d]/g, '');
    const d = document.createElement('dialog'); d.className = 'box sosbox'; d.setAttribute('aria-labelledby', 'sos-t');
    d.innerHTML = html`<h2 id="sos-t">Get help now</h2><a class="btn wide big" href="tel:15">Call the police: 15</a><button class="btn wide" id="alert">Alert our safety team</button><p class="hint" id="astat" role="status">${r.sos ? 'Alert sent. Our team can see your ride.' : 'Sends your ride, driver and location to our team. It doesn’t call the police.'}</p>
      ${ph ? html`<a class="btn ghost wide" href="sms:${ph}?&body=${msg}">Text ${user.contact_name}</a><a class="btn ghost wide" target="_blank" rel="noopener" href="https://wa.me/${ph.replace(/^0/, '92').replace('+', '')}?text=${msg}">WhatsApp ${user.contact_name}</a>` : html`<p class="hint">Add an emergency contact before your next ride to message her from here.</p>`}<form method="dialog"><button class="link">Close</button></form>`;
    document.body.append(d); d.addEventListener('close', () => { d.remove(); $('#sos')?.focus(); }); d.showModal();
    act($('#alert', d), async () => {
      const st = $('#astat', d); st.textContent = 'Sending…'; let ok = false;
      const pos = navigator.geolocation ? new Promise((y) => navigator.geolocation.getCurrentPosition((p) => y({ lat: p.coords.latitude, lng: p.coords.longitude }), () => y({}), { timeout: 3000, maximumAge: 60000 })) : {};
      try { await api('POST', `/rides/${r.id}/sos`, await Promise.race([pos, new Promise((y) => setTimeout(() => y({}), 3500))])); ok = true; } finally { st.textContent = ok ? `Alert sent at ${time(Date.now())}. If you’re in danger, call 15 as well.` : 'The alert didn’t send. Call 15 now.'; } r.sos = true;
    });
  }
  await paint();
}

async function drivers() {
  title('Drivers'); main.className = 'page wide';
  main.innerHTML = html`<h1>Your drivers</h1><p class="lead">Favourites see your requests first when they’re online.</p><div id="l"></div>`;
  const draw = live('/stream', async () => {
    const { drivers: d } = await api('GET', '/drivers'); const on = document.activeElement?.dataset?.id;
    const card = (x) => html`<li class="dcard">${face(x.name)}<div><h3>${x.name}</h3><p>${x.car_color} ${x.car_model}</p><p>${rating(x.rating, x.rating_count)} <span class="dim">${x.trips} ride${x.trips === 1 ? '' : 's'}</span></p></div><span class="state ${x.busy ? 'busy' : x.online ? 'on' : ''}">${x.busy ? 'On a ride' : x.online ? 'Online' : 'Offline'}</span><button class="btn ghost" data-id="${x.id}" aria-pressed="${x.favourite}">${x.favourite ? 'Remove' : 'Save'}<span class="sr"> ${x.name}${x.favourite ? ' from' : ' to'} favourites</span></button></li>`;
    const fav = d.filter((x) => x.favourite), rest = d.filter((x) => !x.favourite);
    $('#l').innerHTML = html`<h2>Favourites</h2>${fav.length ? html`<ul class="dlist">${fav.map(card)}</ul>` : html`<p class="empty">No favourites yet. Save a driver below, or after a ride you enjoyed.</p>`}<h2>Online now</h2>${rest.length ? html`<ul class="dlist">${rest.map(card)}</ul>` : html`<p class="empty">No other drivers are online right now. You can still request a ride, and she’ll see it when she signs in.</p>`}`;
    $$('[data-id]').forEach((b) => act(b, async () => { await api(b.getAttribute('aria-pressed') === 'true' ? 'DELETE' : 'PUT', `/favourites/${b.dataset.id}`); await draw(); })); if (on) $(`[data-id="${on}"]`)?.focus();
  });
  await draw();
}
async function history_() {
  title('Ride history'); main.className = 'page wide'; const { rides } = await api('GET', '/rides/history'), d = user.role === 'driver';
  const done = rides.filter((r) => r.status === 'completed');
  main.innerHTML = html`<h1>Ride history</h1>${rides.length ? html`<p class="lead">${done.length} completed ride${done.length === 1 ? '' : 's'}, ${rs(done.reduce((a, r) => a + r.fare, 0))} ${d ? 'earned' : 'spent'}.</p><ul class="hist">${rides.map((r) => html`<li><time datetime="${r.requested_at}">${when(r.requested_at)}</time><div><h2>${r.pickup} to ${r.dropoff}</h2><p>${d ? `With ${r.passenger_name}` : r.driver_name ? `${r.driver_name}, ${r.car_model}` : 'No driver'}${r.stars ? html` <span class="rate">${star}<span class="sr">Rated </span>${r.stars}</span>` : ''}</p></div>${r.status === 'completed' ? html`<strong>${rs(r.fare)}</strong>` : html`<span class="state">Cancelled</span>`}</li>`)}</ul>` : html`<p class="empty">Your rides will appear here.</p><a class="btn" href="${HOME[user.role]}">${d ? 'Go to your dashboard' : 'Book a ride'}</a>`}`;
}

// ---------------- driver ----------------
async function drive() {
  title('Drive'); let { driver } = await api('GET', '/driver');
  if (driver.status !== 'approved') return apply(driver);
  const map = split(), side = $('#side'); $('#vh').textContent = 'Driver dashboard'; let sig = null, watch = null, demoT = null, hidden = new Set(), pos = driver.lat ? [driver.lat, driver.lng] : null, cur = null, sent = 0;
  const send = async (la, ln) => { pos = [la, ln]; if (cur) map.show({ ...at(cur), car: pos }); await api('POST', '/driver/location', { lat: la, lng: ln }); };
  const track_ = (on) => {
    if (on && watch === null && navigator.geolocation) watch = navigator.geolocation.watchPosition((p) => { if (!demoT && Date.now() - sent > 4000) { sent = Date.now(); send(p.coords.latitude, p.coords.longitude).catch(() => {}); } }, () => {}, { enableHighAccuracy: true });
    if (!on && watch !== null) { navigator.geolocation.clearWatch(watch); watch = null; }
  };
  const stopDemo = () => { clearInterval(demoT); demoT = null; }; leave.push(() => { track_(false); stopDemo(); });
  const paint = async () => {
    const [{ driver: d }, { ride: r }, { rides }] = await Promise.all([api('GET', '/driver'), api('GET', '/rides/current'), api('GET', '/rides/open')]); driver = d; cur = r; track_(d.online || !!r);
    const open = rides.filter((x) => !hidden.has(x.id)), s = [d.online, d.trips, r?.id, r?.status, r?.sos, open.map((x) => x.id)].join();
    map.show(r ? { ...at(r), car: pos } : { from: null, to: null, car: pos }); if (s === sig) return; const was = sig; sig = s;
    side.innerHTML = html`<h2 tabindex="-1">${r ? { accepted: 'Go to pickup', arrived: 'Start the ride', ongoing: 'Drive to drop-off' }[r.status] : d.online ? open.length ? 'New requests' : 'You’re online' : 'You’re offline'}</h2>
      ${r ? job(r) : html`<dl class="nums"><div><dt>Today</dt><dd>${rs(d.earned_today)}</dd></div><div><dt>Rides today</dt><dd>${d.trips_today}</dd></div><div><dt>Rating</dt><dd>${d.rating ? d.rating.toFixed(1) : 'New'}</dd></div></dl>
      <button class="btn wide ${d.online ? 'ghost' : ''}" id="on">${d.online ? 'Go offline' : 'Go online'}</button>
      ${d.online ? open.length ? html`<ul class="reqs">${open.map((x) => html`<li><p><b>${x.passenger_name}</b> ${x.favourite && html`<span class="tag">Saved you as a favourite</span>`}<strong>${rs(x.fare)}</strong></p>${trip(x)}<p class="dim">${x.distance_km} km, ${x.ride_type}</p><div class="row"><button class="btn" data-take="${x.id}">Accept<span class="sr"> ride with ${x.passenger_name}</span></button><button class="btn ghost" data-hide="${x.id}">Hide<span class="sr"> request from ${x.passenger_name}</span></button></div></li>`)}</ul>` : html`<p class="empty">Requests will appear here. Keep this page open.</p>` : html`<p class="empty">Go online when you’re ready to take rides.</p>`}`}`;
    act($('#on'), async () => { await api('POST', '/driver/online', { online: !d.online }); await refresh(); });
    $$('[data-take]').forEach((b) => act(b, async () => { try { await api('POST', `/rides/${b.dataset.take}/accept`); } finally { await refresh(); } })); $$('[data-hide]').forEach((b) => { b.onclick = () => { hidden.add(b.dataset.hide); refresh(); }; });
    if (r) wire(r); if (was !== null) $('h2', side)?.focus();
  };
  const job = (r) => html`<div class="driver">${face(r.passenger_name)}<div><b>${r.passenger_name}</b><span>${r.ride_type} ride, ${rs(r.fare)}</span></div><a class="btn ghost" href="tel:${r.passenger_phone.replace(/[^+\d]/g, '')}">Call<span class="sr"> ${r.passenger_name}</span></a></div>${trip(r)}
    ${r.status === 'accepted' && html`<button class="btn wide" id="next" data-s="arrived">I’ve arrived</button>`}
    ${r.status === 'arrived' && html`<form id="pinf">${field('pin', 'Passenger’s 4-digit PIN', { hint: 'Ask her to read it to you.', attrs: 'inputmode="numeric" maxlength="4" autocomplete="off" class="pinin"' })}<button class="btn wide" type="submit">Start ride</button></form>`}
    ${r.status === 'ongoing' && html`<button class="btn wide" id="next" data-s="completed">Complete ride</button><p class="total">Collect <b>${rs(r.fare)}</b> in cash</p>`}
    ${demo && r.status !== 'arrived' && html`<button class="btn ghost wide" id="sim">Simulate the drive</button><p class="hint">Demo only: moves your car along the route so you can test live tracking.</p>`}${r.status !== 'ongoing' && html`<button class="link" id="cancel">Cancel ride</button>`}`;
  function wire(r) {
    const n = $('#next'); act(n, async () => { stopDemo(); await api('POST', `/rides/${r.id}/status`, { status: n.dataset.s }); if (n.dataset.s === 'completed') toast(`Ride complete. ${rs(r.fare)} added to today.`); await refresh(); });
    if ($('#pinf')) onSubmit($('#pinf'), async (d) => { await api('POST', `/rides/${r.id}/status`, { status: 'ongoing', pin: d.pin }); await refresh(); });
    act($('#cancel'), async () => { if (await confirmBox('Cancel this ride?', 'Your passenger will need to find another driver.', 'Cancel ride', 'Keep ride')) { stopDemo(); await api('POST', `/rides/${r.id}/cancel`); await refresh(); } });
    act($('#sim'), async () => { stopDemo(); const a = r.status === 'accepted' ? (pos ?? [r.plat - .03, r.plng - .02]) : [r.plat, r.plng], b = r.status === 'accepted' ? [r.plat, r.plng] : [r.dlat, r.dlng]; let i = 0; demoT = setInterval(() => { i++; const k = i / 20; send(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k).catch(() => {}); if (i >= 20) stopDemo(); }, 900); });
  }
  const refresh = live('/stream', paint); await paint();
}
const shrink = (file) => new Promise((ok, no) => { // photos are made smaller on the phone before upload
  if (!file?.size) return ok(null); const i = new Image(), u = URL.createObjectURL(file);
  i.onload = () => { const k = Math.min(1, 1400 / Math.max(i.width, i.height)), c = document.createElement('canvas'); c.width = i.width * k; c.height = i.height * k; c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(u); ok(c.toDataURL('image/jpeg', .84)); };
  i.onerror = () => no(new ApiError('One of those photos can’t be opened. Use a JPG or PNG.')); i.src = u;
});
function apply(d) {
  title('Driver application'); main.className = 'page'; live('/stream', async () => { const x = (await api('GET', '/driver')).driver; if (x.status !== d.status) { if (x.status === 'approved') toast('You’re approved. Welcome!'); render(true); } });
  if (d.status === 'pending') { main.innerHTML = html`<h1>We’re checking your details</h1><p class="lead">A person on our team reviews every driver. This page will update when she’s done.</p><dl class="nums"><div><dt>Car</dt><dd>${d.car_color} ${d.car_model}</dd></div><div><dt>Plate</dt><dd>${d.plate}</dd></div></dl>`; return; }
  const file = (n, l, h) => html`<div class="field"><label for="${n}">${l}</label><p class="hint" id="${n}-hint">${h}</p><input type="file" id="${n}" name="${n}" accept="image/jpeg,image/png,image/webp" aria-describedby="${n}-hint ${n}-err"><p class="err" id="${n}-err"></p></div>`;
  main.innerHTML = html`<h1>Apply to drive</h1><p class="lead">It takes about three minutes. Only our review team sees your photos.</p>${d.status === 'rejected' && html`<p class="alarm"><b>Please fix this and apply again:</b> ${d.review_note}</p>`}
    <form id="f" class="grid2">${field('licence', 'Driving licence number', { value: d.licence_number ?? '' })}${field('plate', 'Number plate', { value: d.plate ?? '' })}${field('model', 'Car make and model', { value: d.car_model ?? '' })}${field('color', 'Car colour', { value: d.car_color ?? '' })}${file('selfie', 'Photo of your face', 'Good light, no sunglasses.')}${file('licencePhoto', 'Photo of your licence', 'All four corners in the picture.')}<p class="form-err err" role="alert"></p><button class="btn" type="submit">Send application</button></form>`;
  onSubmit($('#f'), async (v) => { await api('POST', '/driver/verify', { ...v, selfie: await shrink(v.selfie), licencePhoto: await shrink(v.licencePhoto) }); await render(true); });
}

// ---------------- review team ----------------
async function admin() {
  title('Review'); main.className = 'page wide'; main.innerHTML = html`<h1>Review desk</h1><div id="l"></div>`; let sig;
  const draw = live('/stream', async () => {
    const { drivers: ds, alerts, totals } = await api('GET', '/admin'), s = JSON.stringify([ds, alerts, totals]); if (s === sig) return; sig = s;
    $('#l').innerHTML = html`<section aria-live="assertive"><h2>Safety alerts</h2>${alerts.length ? alerts.map((a) => html`<article class="alert"><h3>${a.passenger} needs help</h3><p>Sent ${when(a.created_at)}. Ride from ${a.pickup} to ${a.dropoff}, ${a.status}.</p><p>${a.driver ? `Driver: ${a.driver}, ${a.car_color} ${a.car_model}, ${a.plate}.` : 'No driver yet.'}</p><div class="row"><a class="btn" href="tel:${a.phone.replace(/[^+\d]/g, '')}">Call ${a.passenger}</a>${a.contact_phone && html`<a class="btn ghost" href="tel:${a.contact_phone.replace(/[^+\d]/g, '')}">Call ${a.contact_name}</a>`}${a.lat && html`<a class="btn ghost" target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=${a.lat}&mlon=${a.lng}#map=16/${a.lat}/${a.lng}">See location</a>`}<button class="link" data-res="${a.id}">Mark as resolved</button></div></article>`) : html`<p class="empty">No open alerts.</p>`}</section>
      <h2>Driver applications</h2>${ds.length ? ds.map((d) => html`<article class="app"><div><h3>${d.name}</h3><dl class="trip"><div><dt>Licence</dt><dd>${d.licence_number}</dd></div><div><dt>Car</dt><dd>${d.car_color} ${d.car_model}, ${d.plate}</dd></div><div><dt>Phone</dt><dd>${d.phone}</dd></div></dl></div>
        <div class="docs">${d.has_docs ? ['selfie', 'licence'].map((k) => html`<a href="/api/admin/document/${d.id}/${k}" target="_blank" data-full><img src="/api/admin/document/${d.id}/${k}" alt="${d.name}, ${k} photo. Opens larger."></a>`) : html`<p class="hint">Demo application, no photos attached.</p>`}</div>
        <form data-d="${d.id}"><div class="field"><label for="n${d.id}">If you’re declining, what should she fix?</label><input id="n${d.id}" name="note"></div><p class="form-err err" role="alert"></p><div class="row"><button class="btn" type="submit" value="1">Approve</button><button class="btn ghost" type="button" data-no>Decline</button></div></form></article>`) : html`<p class="empty">No applications waiting.</p>`}
      <h2>So far</h2><dl class="nums"><div><dt>Approved drivers</dt><dd>${totals.drivers}</dd></div><div><dt>Passengers</dt><dd>${totals.passengers}</dd></div><div><dt>Completed rides</dt><dd>${totals.rides}</dd></div></dl>`;
    $$('[data-res]').forEach((b) => act(b, async () => { await api('POST', `/admin/alerts/${b.dataset.res}/resolve`); await draw(); }));
    $$('[data-d]').forEach((f) => { const say = async (approve) => { await api('POST', `/admin/drivers/${f.dataset.d}`, { approve, note: f.note.value }); toast(approve ? 'Approved. She can go online now.' : 'Declined. She’ll see your note.'); await draw(); }; onSubmit(f, () => say(true)); $('[data-no]', f).onclick = () => say(false).catch((e) => { $('.form-err', f).textContent = e.message; f.note.focus(); }); });
  });
  await draw();
}

// ---------------- shared tracking link (no account needed) ----------------
async function track(token) {
  title('Live ride'); const map = split(), side = $('#side'); $('#vh').textContent = 'Live ride'; let sig;
  const T = { requested: 'Waiting for a driver', accepted: 'Her driver is on the way', arrived: 'Her driver has arrived', ongoing: 'On her way', completed: 'She has arrived' };
  const paint = async () => {
    let r; try { ({ ride: r } = await api('GET', `/track/${token}`)); } catch (e) { if (e.status !== 404) throw e; leave.splice(1).forEach((f) => f()); side.innerHTML = html`<h2 tabindex="-1">This link has ended</h2><p>Tracking stops when the ride finishes or is cancelled. Ask her for a new link.</p>`; return; }
    map.show(at(r)); const s = [r.status, r.sos, r.driver_name].join(); if (s === sig) return; sig = s;
    side.innerHTML = html`<div aria-live="polite"><h2 tabindex="-1">${T[r.status]}</h2><p>You’re following ${r.passenger_name}’s ride. This page updates by itself.</p></div>${r.sos && html`<p class="alarm" role="alert"><b>${r.passenger_name} has sent an alert.</b> Call her now, or call the police on <a href="tel:15">15</a>.</p>`}${steps(r.status)}${r.driver_name && html`<div class="driver">${face(r.driver_name)}<div><b>${r.driver_name}</b><span>${r.car_color} ${r.car_model}</span></div><span class="plate"><span class="sr">Number plate </span>${r.plate}</span></div>`}${trip(r)}`;
  };
  live(`/track/${token}/stream`, paint); await paint();
}

({ user, demo } = await api('GET', '/me').catch(() => ({ user: null, demo: false })));
render();
