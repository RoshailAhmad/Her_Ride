import express from 'express';
import helmet from 'helmet';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { randomInt } from 'node:crypto';
import { hashPassword, checkPassword, newToken, sha, limiter } from './security.js';
import { quote, RIDE_TYPES } from './fares.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIVE = `('requested','accepted','arrived','ongoing')`;
const DAY = 86400e3;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

class Oops extends Error { constructor(status, msg, field) { super(msg); this.status = status; this.field = field; } }
const need = (ok, msg, field, status = 400) => { if (!ok) throw new Oops(status, msg, field); };
const str = (v, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function createApp(db, { production = process.env.NODE_ENV === 'production', authLimit = 20 } = {}) {
  const app = express();
  if (production) app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'", "'wasm-unsafe-eval'"], styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:', 'https://tile.openstreetmap.org'], connectSrc: ["'self'", 'blob:', 'data:'],
      workerSrc: ["'self'", 'blob:'], fontSrc: ["'self'"], frameAncestors: ["'none'"], upgradeInsecureRequests: production ? [] : null,
    } },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' }, // OpenStreetMap needs a referrer
    crossOriginEmbedderPolicy: false,
  }));
  app.use(express.json({ limit: '7mb' }));

  // ---------- live updates (server-sent events) ----------
  const streams = new Map(); // userId -> Set(res)
  const watchers = new Map(); // rideId -> Set(res), for shared tracking links
  const push = (map, key, type = 'update') => map.get(key)?.forEach((r) => r.write(`event: ${type}\ndata: {}\n\n`));
  const open = (map, key, req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    res.write('retry: 3000\n\n');
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(res);
    const beat = setInterval(() => res.write(': hi\n\n'), 25000);
    req.on('close', () => { clearInterval(beat); map.get(key)?.delete(res); if (!map.get(key)?.size) map.delete(key); });
  };
  const tellRide = (ride) => { push(streams, ride.passenger_id); if (ride.driver_id) push(streams, ride.driver_id); push(watchers, ride.id); };
  const tellRole = async (role) => {
    const { rows } = await db.query('SELECT id FROM users WHERE role=$1', [role]);
    rows.forEach((u) => push(streams, u.id));
  };

  // ---------- sessions ----------
  const cookieName = 'rhw';
  const readCookie = (req) => (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  const signIn = async (res, userId) => {
    const token = newToken();
    await db.query('DELETE FROM sessions WHERE expires_at < now()');
    await db.query('INSERT INTO sessions VALUES ($1,$2,$3)', [sha(token), userId, new Date(Date.now() + 7 * DAY)]);
    res.cookie(cookieName, token, { httpOnly: true, sameSite: 'strict', secure: production, maxAge: 7 * DAY, path: '/' });
  };
  app.use('/api', async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const token = readCookie(req);
    if (token) {
      const { rows } = await db.query(`SELECT u.id,u.name,u.email,u.phone,u.role,u.contact_name,u.contact_phone
        FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now()`, [sha(token)]);
      req.user = rows[0];
    }
    next();
  });
  const only = (...roles) => (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Please sign in first.' });
    if (roles.length && !roles.includes(req.user.role)) return res.status(403).json({ error: 'This page is not available for your account.' });
    next();
  };
  const authLimiter = limiter({ max: authLimit, windowMs: 10 * 60e3 });
  const id = (v) => { need(UUID.test(v), 'Not found.', null, 404); return v; };

  app.post('/api/signup', authLimiter, async (req, res) => {
    const b = req.body ?? {};
    const name = str(b.name, 80), email = str(b.email).toLowerCase(), phone = str(b.phone, 24), pw = typeof b.password === 'string' ? b.password : '';
    need(name.length >= 2, 'Enter your full name.', 'name');
    need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email, like you@example.com.', 'email');
    need(/^[+\d][\d\s-]{8,}$/.test(phone), 'Enter a phone number, like 0300 1234567.', 'phone');
    need(pw.length >= 10 && pw.length <= 200, 'Use at least 10 characters for your password.', 'password');
    need(['passenger', 'driver'].includes(b.role), 'Choose whether you want to ride or drive.', 'role');
    const hash = await hashPassword(pw);
    const userId = await db.tx(async (t) => {
      const r = await t.query('INSERT INTO users(name,email,phone,password_hash,role) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (email) DO NOTHING RETURNING id', [name, email, phone, hash, b.role]);
      need(r.rows[0], 'An account with this email already exists. Sign in instead.', 'email', 409);
      if (b.role === 'driver') await t.query('INSERT INTO drivers(user_id) VALUES ($1)', [r.rows[0].id]);
      return r.rows[0].id;
    });
    await signIn(res, userId);
    res.status(201).json({ role: b.role });
  });

  const dummy = hashPassword('not-a-real-password');
  app.post('/api/login', authLimiter, async (req, res) => {
    const email = str(req.body?.email).toLowerCase(), pw = typeof req.body?.password === 'string' ? req.body.password.slice(0, 200) : '';
    const { rows } = await db.query('SELECT id,role,password_hash FROM users WHERE email=$1', [email]);
    const ok = await checkPassword(pw, rows[0]?.password_hash ?? await dummy); // same work either way
    need(ok && rows[0], 'That email and password don\u2019t match. Check both and try again.', 'password', 401);
    await signIn(res, rows[0].id);
    res.json({ role: rows[0].role });
  });
  app.post('/api/logout', async (req, res) => {
    const token = readCookie(req);
    if (token) await db.query('DELETE FROM sessions WHERE token_hash=$1', [sha(token)]);
    if (req.user?.role === 'driver') await db.query('UPDATE drivers SET online=false WHERE user_id=$1', [req.user.id]);
    res.clearCookie(cookieName, { path: '/' }).json({ ok: true });
  });
  app.get('/api/me', (req, res) => res.json({ user: req.user ?? null, demo: !production }));
  app.put('/api/me/contact', only('passenger'), async (req, res) => {
    const name = str(req.body?.name, 80), phone = str(req.body?.phone, 24);
    need(name.length >= 2, 'Enter your contact\u2019s name.', 'name');
    need(/^[+\d][\d\s-]{8,}$/.test(phone), 'Enter a phone number, like 0300 1234567.', 'phone');
    await db.query('UPDATE users SET contact_name=$2, contact_phone=$3 WHERE id=$1', [req.user.id, name, phone]);
    res.json({ ok: true });
  });
  app.get('/api/stream', only(), (req, res) => open(streams, req.user.id, req, res));

  // ---------- places, fares, nearby drivers ----------
  app.get('/api/places', async (req, res) => res.json({ places: (await db.query('SELECT * FROM places ORDER BY name')).rows }));
  const route = async (from, to) => {
    need(Number.isInteger(from), 'Choose where to pick you up.', 'pickup');
    need(Number.isInteger(to), 'Choose where you\u2019re going.', 'dropoff');
    need(from !== to, 'Pickup and drop-off are the same place. Change one of them.', 'dropoff');
    const { rows } = await db.query('SELECT * FROM places WHERE id = ANY($1::int[])', [[from, to]]);
    need(rows.length === 2, 'Choose places from the list.', 'pickup');
    return quote(rows.find((p) => p.id === from), rows.find((p) => p.id === to));
  };
  app.get('/api/quote', async (req, res) => res.json(await route(Number(req.query.from), Number(req.query.to))));
  app.get('/api/drivers', only('passenger'), async (req, res) => {
    const { rows } = await db.query(`SELECT c.id,c.name,c.car_model,c.car_color,c.rating,c.rating_count,c.trips,c.busy,c.online,
      round(c.lat::numeric,2)::float8 AS lat, round(c.lng::numeric,2)::float8 AS lng, f.driver_id IS NOT NULL AS favourite
      FROM driver_cards c LEFT JOIN favourites f ON f.driver_id=c.id AND f.passenger_id=$1
      WHERE c.status='approved' AND (c.online OR f.driver_id IS NOT NULL) ORDER BY c.online DESC, c.rating DESC NULLS LAST`, [req.user.id]);
    res.json({ drivers: rows });
  });

  // ---------- rides ----------
  const RIDE = `SELECT r.id,r.status,r.ride_type,r.distance_km,r.fare,r.pin,r.share_token,r.passenger_id,r.driver_id,r.requested_at,r.accepted_at,r.completed_at,
    p.name AS pickup,p.area AS pickup_area,p.lat AS plat,p.lng AS plng,d.name AS dropoff,d.area AS dropoff_area,d.lat AS dlat,d.lng AS dlng,
    pu.name AS passenger_name, pu.phone AS passenger_phone, c.name AS driver_name,c.car_model,c.car_color,c.plate,c.rating,c.trips,c.lat,c.lng,
    du.phone AS driver_phone, rt.stars, EXISTS(SELECT 1 FROM favourites f WHERE f.passenger_id=r.passenger_id AND f.driver_id=r.driver_id) AS favourite,
    EXISTS(SELECT 1 FROM sos_alerts s WHERE s.ride_id=r.id AND s.resolved_at IS NULL) AS sos
    FROM rides r JOIN places p ON p.id=r.pickup_id JOIN places d ON d.id=r.dropoff_id JOIN users pu ON pu.id=r.passenger_id
    LEFT JOIN driver_cards c ON c.id=r.driver_id LEFT JOIN users du ON du.id=r.driver_id LEFT JOIN ratings rt ON rt.ride_id=r.id`;
  const forDriver = ({ pin, share_token, ...r }) => r; // the driver must ask for the PIN
  const log = (t, ride, status, actor) => t.query('INSERT INTO ride_events(ride_id,status,actor_id) VALUES ($1,$2,$3)', [ride, status, actor]);

  app.post('/api/rides', only('passenger'), async (req, res) => {
    const b = req.body ?? {};
    need(Object.hasOwn(RIDE_TYPES, b.type ?? ''), 'Choose a ride type.', 'type');
    const q = await route(b.pickup, b.dropoff); // the fare is always worked out here, never taken from the browser
    try {
      await db.tx(async (t) => {
        const { rows } = await t.query(`INSERT INTO rides(passenger_id,pickup_id,dropoff_id,ride_type,distance_km,fare,pin,share_token)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [req.user.id, b.pickup, b.dropoff, b.type, q.km, q.fares[b.type].fare, String(randomInt(1000, 10000)), newToken(16)]);
        await log(t, rows[0].id, 'requested', req.user.id);
      });
    } catch (e) { if (e.code === '23505') throw new Oops(409, 'You already have a ride in progress.'); throw e; }
    await tellRole('driver');
    res.status(201).json({ ok: true });
  });
  app.get('/api/rides/current', only('passenger', 'driver'), async (req, res) => {
    const mine = req.user.role === 'driver' ? 'r.driver_id' : 'r.passenger_id';
    let { rows } = await db.query(`${RIDE} WHERE ${mine}=$1 AND r.status IN ${LIVE}`, [req.user.id]);
    if (!rows[0] && req.user.role === 'passenger') // a finished ride stays on screen until it is rated or skipped
      ({ rows } = await db.query(`${RIDE} WHERE r.passenger_id=$1 AND r.status='completed' AND rt.stars IS NULL AND r.completed_at > now()-interval '30 minutes' ORDER BY r.completed_at DESC LIMIT 1`, [req.user.id]));
    res.json({ ride: rows[0] ? (req.user.role === 'driver' ? forDriver(rows[0]) : rows[0]) : null });
  });
  app.get('/api/rides/history', only('passenger', 'driver'), async (req, res) => {
    const mine = req.user.role === 'driver' ? 'r.driver_id' : 'r.passenger_id';
    const { rows } = await db.query(`${RIDE} WHERE ${mine}=$1 AND r.status IN ('completed','cancelled') ORDER BY r.requested_at DESC LIMIT 100`, [req.user.id]);
    res.json({ rides: rows.map(({ pin, share_token, passenger_phone, driver_phone, ...r }) => r) });
  });
  app.get('/api/rides/open', only('driver'), async (req, res) => {
    const { rows } = await db.query(`${RIDE} WHERE r.status='requested' AND EXISTS(SELECT 1 FROM drivers x WHERE x.user_id=$1 AND x.online)
      ORDER BY EXISTS(SELECT 1 FROM favourites f WHERE f.passenger_id=r.passenger_id AND f.driver_id=$1) DESC, r.requested_at LIMIT 20`, [req.user.id]);
    res.json({ rides: rows.map(({ passenger_phone, pin, share_token, ...r }) => ({ ...r, passenger_name: r.passenger_name.split(' ')[0] })) });
  });
  app.post('/api/rides/:id/accept', only('driver'), async (req, res) => {
    const rid = id(req.params.id);
    let ride;
    try {
      ride = await db.tx(async (t) => {
        // One UPDATE decides the winner, so two drivers can never get the same ride.
        const { rows } = await t.query(`UPDATE rides SET driver_id=$2,status='accepted',accepted_at=now() WHERE id=$1 AND status='requested'
          AND EXISTS(SELECT 1 FROM drivers WHERE user_id=$2 AND online AND status='approved') RETURNING *`, [rid, req.user.id]);
        need(rows[0], 'That ride has just been taken or cancelled.', null, 409);
        await log(t, rid, 'accepted', req.user.id);
        return rows[0];
      });
    } catch (e) { if (e.code === '23505') throw new Oops(409, 'Finish your current ride first.'); throw e; }
    tellRide(ride); await tellRole('driver');
    res.json({ ok: true });
  });
  const STEP = { arrived: 'accepted', ongoing: 'arrived', completed: 'ongoing' };
  app.post('/api/rides/:id/status', only('driver'), async (req, res) => {
    const rid = id(req.params.id), to = req.body?.status;
    need(Object.hasOwn(STEP, to ?? ''), 'That step isn\u2019t available.');
    const ride = await db.tx(async (t) => {
      const cur = (await t.query('SELECT * FROM rides WHERE id=$1 AND driver_id=$2 FOR UPDATE', [rid, req.user.id])).rows[0];
      need(cur, 'Ride not found.', null, 404);
      need(cur.status === STEP[to], 'This ride has already moved on.', null, 409);
      if (to === 'ongoing') {
        const { rows } = await t.query(`SELECT count(*)::int AS n FROM ride_events WHERE ride_id=$1 AND status='wrong_pin' AND at>now()-interval '10 minutes'`, [rid]);
        need(rows[0].n < 5, 'Too many wrong PINs. Wait 10 minutes, or cancel the ride.', 'pin', 429);
        if (str(req.body?.pin, 4) !== cur.pin) return { wrong: true };
      }
      await t.query(`UPDATE rides SET status=$2, completed_at=CASE WHEN $2='completed' THEN now() ELSE completed_at END WHERE id=$1`, [rid, to]);
      await log(t, rid, to, req.user.id);
      return cur;
    });
    if (ride.wrong) { await log(db, rid, 'wrong_pin', req.user.id); throw new Oops(400, 'That PIN doesn\u2019t match. Ask your passenger to read it again.', 'pin'); }
    tellRide(ride);
    res.json({ ok: true });
  });
  app.post('/api/rides/:id/cancel', only('passenger', 'driver'), async (req, res) => {
    const rid = id(req.params.id);
    const ride = await db.tx(async (t) => {
      const { rows } = await t.query(`UPDATE rides SET status='cancelled',cancelled_by=$2 WHERE id=$1 AND (passenger_id=$2 OR driver_id=$2)
        AND status IN ('requested','accepted','arrived') RETURNING *`, [rid, req.user.id]);
      need(rows[0], 'This ride can\u2019t be cancelled now.', null, 409);
      await log(t, rid, 'cancelled', req.user.id);
      return rows[0];
    });
    tellRide(ride); await tellRole('driver');
    res.json({ ok: true });
  });
  app.post('/api/rides/:id/rate', only('passenger'), async (req, res) => {
    const rid = id(req.params.id), stars = req.body?.stars;
    need(Number.isInteger(stars) && stars >= 1 && stars <= 5, 'Choose 1 to 5 stars.', 'stars');
    const { rows } = await db.query(`INSERT INTO ratings(ride_id,driver_id,stars,comment) SELECT id,driver_id,$3,$4 FROM rides
      WHERE id=$1 AND passenger_id=$2 AND status='completed' ON CONFLICT DO NOTHING RETURNING ride_id`, [rid, req.user.id, stars, str(req.body?.comment, 400) || null]);
    need(rows[0], 'This ride can\u2019t be rated.', null, 409);
    res.json({ ok: true });
  });

  // ---------- safety ----------
  app.post('/api/rides/:id/sos', only('passenger'), async (req, res) => {
    const rid = id(req.params.id);
    const num = (v, m) => (typeof v === 'number' && Math.abs(v) <= m ? v : null);
    const { rows } = await db.query(`INSERT INTO sos_alerts(ride_id,user_id,lat,lng) SELECT id,$2,$3,$4 FROM rides
      WHERE id=$1 AND passenger_id=$2 AND status IN ${LIVE} AND NOT EXISTS(SELECT 1 FROM sos_alerts WHERE ride_id=$1 AND resolved_at IS NULL) RETURNING id`,
      [rid, req.user.id, num(req.body?.lat, 90), num(req.body?.lng, 180)]);
    if (!rows[0]) need((await db.query('SELECT 1 FROM sos_alerts WHERE ride_id=$1 AND user_id=$2 AND resolved_at IS NULL', [rid, req.user.id])).rows[0], 'There is no live ride to send an alert for.', null, 409);
    await tellRole('admin'); push(streams, req.user.id); push(watchers, rid);
    res.json({ ok: true });
  });
  const shared = async (token) => (await db.query(`${RIDE} WHERE r.share_token=$1 AND (r.status IN ${LIVE} OR r.completed_at>now()-interval '1 hour')`, [str(token, 64)])).rows[0];
  app.get('/api/track/:token', async (req, res) => {
    const r = await shared(req.params.token);
    need(r, 'This tracking link has ended.', null, 404);
    const { status, pickup, dropoff, plat, plng, dlat, dlng, driver_name, car_model, car_color, plate, lat, lng, sos, distance_km } = r;
    res.json({ ride: { status, pickup, dropoff, plat, plng, dlat, dlng, driver_name, car_model, car_color, plate, lat, lng, sos, distance_km, passenger_name: r.passenger_name.split(' ')[0] } });
  });
  app.get('/api/track/:token/stream', async (req, res) => {
    const r = await shared(req.params.token);
    need(r, 'This tracking link has ended.', null, 404);
    open(watchers, r.id, req, res);
  });

  // ---------- favourites ----------
  app.put('/api/favourites/:id', only('passenger'), async (req, res) => {
    const { rows } = await db.query(`INSERT INTO favourites(passenger_id,driver_id) SELECT $1,user_id FROM drivers WHERE user_id=$2 AND status='approved'
      ON CONFLICT DO NOTHING RETURNING driver_id`, [req.user.id, id(req.params.id)]);
    res.json({ ok: true, added: !!rows[0] });
  });
  app.delete('/api/favourites/:id', only('passenger'), async (req, res) => {
    await db.query('DELETE FROM favourites WHERE passenger_id=$1 AND driver_id=$2', [req.user.id, id(req.params.id)]);
    res.json({ ok: true });
  });

  // ---------- drivers ----------
  app.get('/api/driver', only('driver'), async (req, res) => {
    const d = (await db.query('SELECT licence_number,plate,car_model,car_color,status,review_note,online,lat,lng FROM drivers WHERE user_id=$1', [req.user.id])).rows[0];
    const s = (await db.query(`SELECT count(*) FILTER (WHERE (completed_at AT TIME ZONE 'Asia/Karachi')::date=(now() AT TIME ZONE 'Asia/Karachi')::date)::int AS trips_today,
      coalesce(sum(fare) FILTER (WHERE (completed_at AT TIME ZONE 'Asia/Karachi')::date=(now() AT TIME ZONE 'Asia/Karachi')::date),0)::int AS earned_today, count(*)::int AS trips FROM rides WHERE driver_id=$1 AND status='completed'`, [req.user.id])).rows[0];
    const c = (await db.query('SELECT rating,rating_count FROM driver_cards WHERE id=$1', [req.user.id])).rows[0];
    res.json({ driver: { ...d, ...s, ...c } });
  });
  const image = (v, field, what) => {
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(typeof v === 'string' ? v : '');
    need(m, `Add ${what} as a JPG, PNG or WebP image.`, field);
    const data = Buffer.from(m[2], 'base64');
    const real = { jpeg: data.subarray(0, 2).toString('hex') === 'ffd8', png: data.subarray(1, 4).toString() === 'PNG', webp: data.subarray(8, 12).toString() === 'WEBP' }[m[1]];
    need(real, `Add ${what} as a JPG, PNG or WebP image.`, field);
    need(data.length < 2.5e6, `Use a smaller image for ${what} (under 2.5 MB).`, field);
    return { mime: `image/${m[1]}`, data };
  };
  app.post('/api/driver/verify', only('driver'), async (req, res) => {
    const b = req.body ?? {}, licence = str(b.licence, 40).toUpperCase(), plate = str(b.plate, 16).toUpperCase(), model = str(b.model, 60), color = str(b.color, 30);
    need(licence.length >= 5, 'Enter your licence number.', 'licence'); need(plate.length >= 4, 'Enter your number plate.', 'plate');
    need(model.length >= 2, 'Enter your car, like Suzuki Swift.', 'model'); need(color.length >= 2, 'Enter your car\u2019s colour.', 'color');
    const selfie = image(b.selfie, 'selfie', 'a clear photo of your face'), doc = image(b.licencePhoto, 'licencePhoto', 'a photo of your licence');
    try {
      await db.tx(async (t) => {
        const { rows } = await t.query(`UPDATE drivers SET licence_number=$2,plate=$3,car_model=$4,car_color=$5,status='pending',review_note=NULL,submitted_at=now()
          WHERE user_id=$1 AND status IN ('unsubmitted','rejected') RETURNING user_id`, [req.user.id, licence, plate, model, color]);
        need(rows[0], 'Your application has already been sent.', null, 409);
        for (const [kind, f] of [['selfie', selfie], ['licence', doc]])
          await t.query(`INSERT INTO driver_documents(driver_id,kind,mime,data) VALUES ($1,$2,$3,$4)
            ON CONFLICT (driver_id,kind) DO UPDATE SET mime=excluded.mime,data=excluded.data,uploaded_at=now()`, [req.user.id, kind, f.mime, f.data]);
      });
    } catch (e) { if (e.code === '23505') throw new Oops(409, 'That licence or number plate is already registered.', 'licence'); throw e; }
    await tellRole('admin');
    res.json({ ok: true });
  });
  app.post('/api/driver/online', only('driver'), async (req, res) => {
    const on = req.body?.online === true;
    const { rows } = await db.query(`UPDATE drivers SET online=$2 WHERE user_id=$1 AND ($2=false OR status='approved') RETURNING online`, [req.user.id, on]);
    need(rows[0], 'You can go online once your application is approved.', null, 403);
    await tellRole('passenger');
    res.json({ online: rows[0].online });
  });
  app.post('/api/driver/location', only('driver'), async (req, res) => {
    const { lat, lng } = req.body ?? {};
    need(Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180, 'Location isn\u2019t valid.');
    await db.query('UPDATE drivers SET lat=$2,lng=$3,located_at=now() WHERE user_id=$1', [req.user.id, lat, lng]);
    const { rows } = await db.query(`SELECT id,passenger_id FROM rides WHERE driver_id=$1 AND status IN ('accepted','arrived','ongoing')`, [req.user.id]);
    if (rows[0]) { push(streams, rows[0].passenger_id); push(watchers, rows[0].id); }
    res.json({ ok: true });
  });

  // ---------- review team ----------
  app.get('/api/admin', only('admin'), async (req, res) => {
    const drivers = (await db.query(`SELECT d.user_id AS id,u.name,u.email,u.phone,d.licence_number,d.plate,d.car_model,d.car_color,d.status,d.submitted_at,
      EXISTS(SELECT 1 FROM driver_documents x WHERE x.driver_id=d.user_id) AS has_docs FROM drivers d JOIN users u ON u.id=d.user_id
      WHERE d.status='pending' ORDER BY d.submitted_at`)).rows;
    const alerts = (await db.query(`SELECT s.id,s.created_at,s.lat,s.lng,r.status,u.name AS passenger,u.phone,u.contact_name,u.contact_phone,c.name AS driver,c.car_model,c.car_color,c.plate,
      p.name AS pickup,d.name AS dropoff FROM sos_alerts s JOIN rides r ON r.id=s.ride_id JOIN users u ON u.id=s.user_id JOIN places p ON p.id=r.pickup_id JOIN places d ON d.id=r.dropoff_id
      LEFT JOIN driver_cards c ON c.id=r.driver_id WHERE s.resolved_at IS NULL ORDER BY s.created_at`)).rows;
    const totals = (await db.query(`SELECT (SELECT count(*)::int FROM drivers WHERE status='approved') AS drivers,(SELECT count(*)::int FROM users WHERE role='passenger') AS passengers,
      (SELECT count(*)::int FROM rides WHERE status='completed') AS rides`)).rows[0];
    res.json({ drivers, alerts, totals });
  });
  app.get('/api/admin/document/:id/:kind', only('admin'), async (req, res) => {
    const { rows } = await db.query('SELECT mime,data FROM driver_documents WHERE driver_id=$1 AND kind=$2', [id(req.params.id), req.params.kind]);
    need(rows[0], 'No photo.', null, 404);
    res.type(rows[0].mime).send(Buffer.from(rows[0].data));
  });
  app.post('/api/admin/drivers/:id', only('admin'), async (req, res) => {
    const ok = req.body?.approve === true, note = str(req.body?.note, 300), did = id(req.params.id);
    need(ok || note.length >= 5, 'Tell her what to fix, so she can apply again.', 'note');
    const { rows } = await db.query(`UPDATE drivers SET status=$2,review_note=$3,reviewed_at=now(),reviewed_by=$4 WHERE user_id=$1 AND status='pending' RETURNING user_id`,
      [did, ok ? 'approved' : 'rejected', ok ? null : note, req.user.id]);
    need(rows[0], 'This application has already been reviewed.', null, 409);
    push(streams, did);
    res.json({ ok: true });
  });
  app.post('/api/admin/alerts/:id/resolve', only('admin'), async (req, res) => {
    const { rows } = await db.query('UPDATE sos_alerts SET resolved_at=now(),resolved_by=$2 WHERE id=$1 AND resolved_at IS NULL RETURNING user_id,ride_id', [id(req.params.id), req.user.id]);
    if (rows[0]) { push(streams, rows[0].user_id); push(watchers, rows[0].ride_id); }
    res.json({ ok: true });
  });
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  // ---------- pages ----------
  const lib = (p) => express.static(path.join(root, 'node_modules', p), { maxAge: '7d' });
  app.use('/vendor/leaflet', lib('leaflet/dist'));
  app.use(express.static(path.join(root, 'public'), { extensions: ['html'], setHeaders: (res, f) => { if (/\.(glb|woff2)$/.test(f)) res.set('Cache-Control', 'public, max-age=604800'); } }));
  app.get(/^\/(login|join|ride|drive|admin|history|drivers|track\/[\w-]+)$/, (req, res) => res.sendFile(path.join(root, 'public/app.html')));
  app.use((req, res) => res.status(404).sendFile(path.join(root, 'public/404.html')));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status ?? err.statusCode ?? 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: err instanceof Oops ? err.message : status === 413 ? 'Those photos are too large. Use smaller ones.' : status < 500 ? 'That request wasn\u2019t valid.' : 'Something went wrong on our side. Please try again.', field: err.field });
  });
  return app;
}
