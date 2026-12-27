import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db/index.js';
import { createApp } from '../server/app.js';
import { seedPlaces, seedDemo, DEMO_PASSWORD } from '../server/seed.js';

let db, server, base;
before(async () => {
  db = await openDb({ url: process.env.TEST_DATABASE_URL ?? '', dir: 'memory://' });
  await seedPlaces(db); await seedDemo(db);
  server = createApp(db, { authLimit: 1000 }).listen(0); base = `http://localhost:${server.address().port}`;
});
after(async () => { server.closeAllConnections(); server.close(); await db.close(); });
const client = () => {
  let cookie = '';
  return async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body && JSON.stringify(body) });
    const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
    return { status: r.status, headers: r.headers, body: await r.json().catch(() => null) };
  };
};
const as = async (email) => { const c = client(); assert.equal((await c('POST', '/api/login', { email, password: DEMO_PASSWORD })).status, 200); return c; };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('passwords are hashed and sessions are stored as hashes', async () => {
  const { rows } = await db.query('SELECT password_hash FROM users'); assert.ok(rows.every((r) => r.password_hash.startsWith('scrypt$') && !r.password_hash.includes(DEMO_PASSWORD)));
  const c = client(); const r = await c('POST', '/api/login', { email: 'rider@demo.pk', password: DEMO_PASSWORD });
  assert.match(r.headers.get('set-cookie'), /HttpOnly/); assert.match(r.headers.get('set-cookie'), /SameSite=Strict/i);
  const raw = r.headers.get('set-cookie').split(';')[0].slice(4); assert.equal((await db.query('SELECT 1 FROM sessions WHERE token_hash=$1', [raw])).rows.length, 0);
});
test('sign-up validates, rejects duplicates and cannot create an admin', async () => {
  const c = client(), ok = { name: 'Test Rider', email: 'T@x.pk', phone: '0300 1234567', password: 'longenough1', role: 'passenger' };
  assert.equal((await c('POST', '/api/signup', { ...ok, password: 'short' })).body.field, 'password');
  assert.equal((await c('POST', '/api/signup', { ...ok, role: 'admin' })).status, 400);
  assert.equal((await c('POST', '/api/signup', ok)).status, 201);
  assert.equal((await c('POST', '/api/signup', { ...ok, email: 't@X.pk' })).status, 409);
  assert.equal((await c('POST', '/api/login', { email: "' OR 1=1 --", password: 'x' })).status, 401);
});
test('each role only reaches its own data', async () => {
  const anon = client(), rider = await as('rider@demo.pk'), driver = await as('hina@demo.pk');
  assert.equal((await anon('GET', '/api/rides/current')).status, 401);
  for (const u of ['/api/admin', '/api/rides/open']) assert.equal((await rider('GET', u)).status, 403);
  assert.equal((await driver('GET', '/api/admin')).status, 403);
  assert.equal((await driver('POST', '/api/rides', {})).status, 403);
  assert.equal((await rider('GET', '/api/admin/document/00000000-0000-0000-0000-000000000000/selfie')).status, 403);
});
test('a full ride: request, race to accept, PIN, complete, rate', async () => {
  const rider = await as('rider@demo.pk'), a = await as('sarah@demo.pk'), b = await as('ayesha@demo.pk'), hina = await as('hina@demo.pk');
  const places = (await rider('GET', '/api/places')).body.places;
  assert.equal((await rider('POST', '/api/rides', { pickup: places[0].id, dropoff: places[0].id, type: 'standard' })).body.field, 'dropoff');
  const q = (await rider('GET', `/api/quote?from=${places[0].id}&to=${places[5].id}`)).body;
  assert.equal((await rider('POST', '/api/rides', { pickup: places[0].id, dropoff: places[5].id, type: 'comfort', fare: 1 })).status, 201);
  assert.equal((await rider('POST', '/api/rides', { pickup: places[0].id, dropoff: places[5].id, type: 'comfort' })).status, 409);
  const ride = (await rider('GET', '/api/rides/current')).body.ride;
  assert.equal(ride.fare, q.fares.comfort.fare, 'the server ignores a fare sent by the browser');
  assert.equal((await a('GET', '/api/rides/open')).body.rides.length, 0, 'offline drivers see nothing');
  for (const d of [a, b]) assert.equal((await d('POST', '/api/driver/online', { online: true })).status, 200);
  const open = (await a('GET', '/api/rides/open')).body.rides[0]; assert.equal(open.pin, undefined); assert.equal(open.passenger_phone, undefined);
  const race = await Promise.all([a, b].map((d) => d('POST', `/api/rides/${ride.id}/accept`)));
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409], 'exactly one driver wins');
  const win = race[0].status === 200 ? a : b;
  assert.equal((await hina('POST', `/api/rides/${ride.id}/status`, { status: 'arrived' })).status, 404);
  assert.equal((await win('GET', '/api/rides/current')).body.ride.pin, undefined);
  assert.equal((await win('POST', `/api/rides/${ride.id}/status`, { status: 'completed' })).status, 409, 'steps cannot be skipped');
  assert.equal((await win('POST', `/api/rides/${ride.id}/status`, { status: 'arrived' })).status, 200);
  assert.equal((await win('POST', `/api/rides/${ride.id}/status`, { status: 'ongoing', pin: ride.pin === '1111' ? '2222' : '1111' })).body.field, 'pin');
  assert.equal((await win('POST', `/api/rides/${ride.id}/status`, { status: 'ongoing', pin: ride.pin })).status, 200);
  const t = await client()('GET', `/api/track/${ride.share_token}`); assert.equal(t.status, 200);
  for (const k of ['pin', 'driver_phone', 'passenger_phone', 'passenger_id']) assert.equal(t.body.ride[k], undefined);
  assert.equal((await rider('POST', `/api/rides/${ride.id}/sos`, { lat: 33.7, lng: 73 })).status, 200);
  assert.equal((await rider('POST', `/api/rides/${ride.id}/sos`, {})).status, 200);
  const admin = await as('admin@demo.pk'); const al = (await admin('GET', '/api/admin')).body.alerts; assert.equal(al.length, 1, 'a second press does not duplicate the alert');
  await admin('POST', `/api/admin/alerts/${al[0].id}/resolve`);
  assert.equal((await win('POST', `/api/rides/${ride.id}/status`, { status: 'completed' })).status, 200);
  assert.equal((await rider('POST', `/api/rides/${ride.id}/rate`, { stars: 6 })).status, 400);
  assert.equal((await rider('POST', `/api/rides/${ride.id}/rate`, { stars: 5 })).status, 200);
  assert.equal((await rider('POST', `/api/rides/${ride.id}/rate`, { stars: 1 })).status, 409);
});
test('five wrong PINs lock the ride start', async () => {
  const rider = await as('rider@demo.pk'), d = await as('zainab@demo.pk'); const p = (await rider('GET', '/api/places')).body.places;
  await rider('POST', '/api/rides', { pickup: p[1].id, dropoff: p[2].id, type: 'standard' }); const r = (await rider('GET', '/api/rides/current')).body.ride;
  await d('POST', '/api/driver/online', { online: true }); assert.equal((await d('POST', `/api/rides/${r.id}/accept`)).status, 200);
  await d('POST', `/api/rides/${r.id}/status`, { status: 'arrived' });
  for (let i = 0; i < 5; i++) assert.equal((await d('POST', `/api/rides/${r.id}/status`, { status: 'ongoing', pin: 'xxxx' })).status, 400);
  assert.equal((await d('POST', `/api/rides/${r.id}/status`, { status: 'ongoing', pin: r.pin })).status, 429);
  assert.equal((await rider('POST', `/api/rides/${r.id}/cancel`)).status, 200);
});
test('a driver cannot go online until a person approves her', async () => {
  const d = client(), admin = await as('admin@demo.pk');
  await d('POST', '/api/signup', { name: 'New Driver', email: 'new@x.pk', phone: '0300 1234567', password: 'longenough1', role: 'driver' });
  assert.equal((await d('POST', '/api/driver/online', { online: true })).status, 403);
  const form = { licence: 'LIC-9999', plate: 'ABC-999', model: 'Suzuki Swift', color: 'Pink', selfie: PNG, licencePhoto: PNG };
  assert.equal((await d('POST', '/api/driver/verify', { ...form, selfie: 'data:image/png;base64,PHNjcmlwdD4=' })).body.field, 'selfie');
  assert.equal((await d('POST', '/api/driver/verify', form)).status, 200);
  const me = (await admin('GET', '/api/admin')).body.drivers.find((x) => x.email === 'new@x.pk');
  assert.equal((await fetch(`${base}/api/admin/document/${me.id}/selfie`)).status, 401);
  assert.equal((await admin('POST', `/api/admin/drivers/${me.id}`, { approve: false })).status, 400);
  assert.equal((await admin('POST', `/api/admin/drivers/${me.id}`, { approve: true })).status, 200);
  assert.equal((await d('POST', '/api/driver/online', { online: true })).status, 200);
});
test('favourites save and remove', async () => {
  const r = await as('rider@demo.pk'); const d = (await r('GET', '/api/drivers')).body.drivers[0];
  await r('PUT', `/api/favourites/${d.id}`); assert.equal((await r('GET', '/api/drivers')).body.drivers.find((x) => x.id === d.id).favourite, true);
  await r('DELETE', `/api/favourites/${d.id}`); assert.equal((await r('GET', '/api/drivers')).body.drivers.find((x) => x.id === d.id).favourite, false);
});
