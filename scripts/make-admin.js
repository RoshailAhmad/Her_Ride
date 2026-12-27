// Create the first reviewer:  ADMIN_PASSWORD="..." node --env-file-if-exists=.env scripts/make-admin.js "Name" email phone
import { openDb } from '../server/db/index.js';
import { hashPassword } from '../server/security.js';
const [name, email, phone] = process.argv.slice(2), pw = process.env.ADMIN_PASSWORD ?? '';
if (!name || !email || !phone || pw.length < 10) { console.error('Usage: ADMIN_PASSWORD="at least 10 characters" node scripts/make-admin.js "Name" email phone'); process.exit(1); }
const db = await openDb();
await db.query(`INSERT INTO users(name,email,phone,password_hash,role) VALUES ($1,$2,$3,$4,'admin')`, [name, email.toLowerCase(), phone, await hashPassword(pw)]);
console.log('Admin created.'); await db.close();
