import { openDb } from './db/index.js';
import { createApp } from './app.js';
import { seedPlaces, seedDemo, DEMO_PASSWORD } from './seed.js';

const production = process.env.NODE_ENV === 'production';
const db = await openDb();
await seedPlaces(db);
// Demo accounts have a public password, so they are never created in production.
const seeded = !production && (await seedDemo(db));
const port = Number(process.env.PORT) || 5000;
const server = createApp(db).listen(port, () => {
  console.log(`\n  Ride Her Way is running: http://localhost:${port}\n  Database: ${db.engine}`);
  if (!production) console.log(`  Demo sign-ins (password ${DEMO_PASSWORD}): rider@demo.pk, sarah@demo.pk, admin@demo.pk${seeded ? '  [created]' : ''}\n`);
});
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { server.closeAllConnections?.(); server.close(async () => { await db.close(); process.exit(0); }); });
