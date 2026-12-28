import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';

export function openStore(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY, ref TEXT UNIQUE NOT NULL, created INTEGER NOT NULL,
      name TEXT NOT NULL,email TEXT NOT NULL,phone TEXT NOT NULL,
      event TEXT NOT NULL,date TEXT NOT NULL,guests INTEGER NOT NULL CHECK(guests>=1),
      plan TEXT NOT NULL,notes TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','completed','cancelled')),
      staffNote TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE TABLE IF NOT EXISTS enquiries (
      id INTEGER PRIMARY KEY, ref TEXT UNIQUE NOT NULL,created INTEGER NOT NULL,
      name TEXT NOT NULL,email TEXT NOT NULL,message TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS recent (
      digest TEXT PRIMARY KEY,ref TEXT NOT NULL,expires INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS recent_expiry ON recent(expires);
  `);
  const insertBooking = db.prepare(
    'INSERT INTO bookings (ref,created,name,email,phone,event,date,guests,plan,notes) VALUES(?,?,?,?,?,?,?,?,?,?)',
  );
  const insertEnquiry = db.prepare(
    'INSERT INTO enquiries(ref,created,name,email,message) VALUES(?,?,?,?,?)',
  );
  function save(booking, data) {
    const now = Date.now();
    const key = createHash('sha256')
      .update(JSON.stringify([booking, data]))
      .digest('hex');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM recent WHERE expires <= ?').run(now);
      const prior = db.prepare('SELECT ref FROM recent WHERE digest=?').get(key);
      if (prior) {
        db.exec('COMMIT');
        return { ref: prior.ref, duplicate: true };
      }
      const ref = (booking ? 'B-' : 'E-') + randomBytes(6).toString('hex').toUpperCase();
      if (booking)
        insertBooking.run(
          ref,
          now,
          data.name,
          data.email,
          data.phone,
          data.event,
          data.date,
          data.guests,
          data.plan,
          data.notes,
        );
      else insertEnquiry.run(ref, now, data.name, data.email, data.message);
      db.prepare('INSERT INTO recent VALUES(?,?,?)').run(key, ref, now + 120000);
      db.exec('COMMIT');
      return { ref, duplicate: false };
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }
  function list(booking, offset) {
    const stmt = booking
      ? 'SELECT * FROM bookings ORDER BY id DESC LIMIT 21 OFFSET ?'
      : 'SELECT * FROM enquiries ORDER BY id DESC LIMIT 21 OFFSET ?';
    const rows = db.prepare(stmt).all(offset);
    return { items: rows.slice(0, 20), more: rows.length > 20 };
  }
  function update(id, item) {
    return db
      .prepare(
        'UPDATE bookings SET status=?, date=?, guests=?, staffNote=?, version=version+1 WHERE id=? AND version=? RETURNING *',
      )
      .get(item.status, item.date, item.guests, item.staffNote, id, item.version);
  }
  return { db, save, list, update };
}
