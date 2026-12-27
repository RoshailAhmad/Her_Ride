import { hashPassword, newToken } from './security.js';
import { quote } from './fares.js';

const PLACES = [
  ['Centaurus Mall', 'F-8, Islamabad', 33.7077, 73.0501], ['F-6 Super Market', 'F-6, Islamabad', 33.7296, 73.0777],
  ['F-7 Jinnah Super', 'F-7, Islamabad', 33.7207, 73.0570], ['F-10 Markaz', 'F-10, Islamabad', 33.6938, 73.0116],
  ['G-9 Karachi Company', 'G-9, Islamabad', 33.6888, 73.0330], ['I-8 Markaz', 'I-8, Islamabad', 33.6680, 73.0750],
  ['FAST-NUCES', 'H-11/4, Islamabad', 33.6561, 73.0135], ['NUST', 'H-12, Islamabad', 33.6425, 72.9900],
  ['Faisal Mosque', 'E-8, Islamabad', 33.7295, 73.0372], ['PIMS Hospital', 'G-8, Islamabad', 33.7045, 73.0555],
  ['Faizabad Interchange', 'Islamabad', 33.6625, 73.0850], ['Saddar', 'Rawalpindi', 33.5970, 73.0530],
  ['Commercial Market', 'Satellite Town, Rawalpindi', 33.6370, 73.0720], ['Bahria Town Phase 4', 'Rawalpindi', 33.5420, 73.0970],
  ['Giga Mall', 'DHA Phase 2, Rawalpindi', 33.5235, 73.1570], ['Islamabad International Airport', 'Fateh Jang Road', 33.5490, 72.8257],
];
// Invented people, for the demo only.
const DRIVERS = [
  ['Sarah Khan', 'sarah@demo.pk', 'Toyota Corolla', 'Pearl white', 'RHW-101', 33.7110, 73.0560, [5, 5, 4, 5]],
  ['Ayesha Malik', 'ayesha@demo.pk', 'Honda City', 'Rose', 'RHW-202', 33.6980, 73.0300, [5, 5, 5]],
  ['Hina Iqbal', 'hina@demo.pk', 'Suzuki Swift', 'Silver', 'RHW-303', 33.6600, 73.0700, [4, 5, 4]],
  ['Zainab Hassan', 'zainab@demo.pk', 'Toyota Vitz', 'Red', 'RHW-404', 33.6100, 73.0600, [5, 4]],
];
export const DEMO_PASSWORD = 'pinkcity123';

export async function seedPlaces(db) {
  for (const p of PLACES) await db.query('INSERT INTO places(name,area,lat,lng) VALUES ($1,$2,$3,$4) ON CONFLICT (name) DO NOTHING', p);
}
export async function seedDemo(db) {
  const { rows } = await db.query('SELECT count(*)::int AS n FROM users');
  if (rows[0].n) return false;
  const hash = await hashPassword(DEMO_PASSWORD);
  const places = (await db.query('SELECT * FROM places ORDER BY id')).rows;
  await db.tx(async (t) => {
    const add = async (name, email, role, contact) => (await t.query(
      `INSERT INTO users(name,email,phone,password_hash,role,contact_name,contact_phone) VALUES ($1,$2,'+92 300 0000000',$3,$4,$5,$6) RETURNING id`,
      [name, email, hash, role, contact?.[0] ?? null, contact?.[1] ?? null])).rows[0].id;
    const rider = await add('Mina Demo', 'rider@demo.pk', 'passenger', ['Ammi', '+92 300 0000001']);
    await add('Review Team', 'admin@demo.pk', 'admin');
    let n = 0;
    for (const [name, email, car, color, plate, lat, lng, stars] of DRIVERS) {
      const id = await add(name, email, 'driver');
      await t.query(`INSERT INTO drivers(user_id,licence_number,plate,car_model,car_color,status,submitted_at,reviewed_at,lat,lng)
        VALUES ($1,$2,$3,$4,$5,'approved',now(),now(),$6,$7)`, [id, `DEMO-${plate}`, plate, car, color, lat, lng]);
      for (const s of stars) {
        const a = places[(n * 3) % 9], b = places[9 + (n * 2) % 5]; n++;
        const q = quote(a, b);
        const r = await t.query(`INSERT INTO rides(passenger_id,driver_id,pickup_id,dropoff_id,ride_type,distance_km,fare,pin,share_token,status,requested_at,accepted_at,completed_at)
          VALUES ($1,$2,$3,$4,'standard',$5,$6,'0000',$7,'completed',now()-make_interval(days=>$8),now()-make_interval(days=>$8),now()-make_interval(days=>$8)) RETURNING id`,
          [rider, id, a.id, b.id, q.km, q.fares.standard.fare, newToken(16), n + 1]);
        await t.query('INSERT INTO ratings(ride_id,driver_id,stars) VALUES ($1,$2,$3)', [r.rows[0].id, id, s]);
      }
    }
    // One application waiting, so the review screen has something to review.
    const p = await add('Noor Fatima', 'noor@demo.pk', 'driver');
    await t.query(`INSERT INTO drivers(user_id,licence_number,plate,car_model,car_color,status,submitted_at) VALUES ($1,'DEMO-RHW-505','RHW-505','Suzuki Alto','Lilac','pending',now())`, [p]);
  });
  return true;
}
