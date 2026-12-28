import { JSDOM } from 'jsdom';
import { setTimeout as pause } from 'node:timers/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scryptSync, randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { once } from 'node:events';
import { createApp } from '../server.js';
import { calendarDate, localDay } from '../validation.js';

const password = randomBytes(16).toString('hex');
const salt = randomBytes(16).toString('hex');
const adminHash = salt + ':' + scryptSync(password, salt, 64).toString('hex');
const booking = {
  fullName: 'Test person',
  emailAddress: 'person@example.org',
  phoneNumber: '+91 9876543210',
  eventDate: '2099-09-10',
  eventType: 'wedding',
  guestCount: '30',
  package: 'custom',
  notes: 'Dinner',
  timeZone: 'Asia/Kolkata',
};
const enquiry = {
  contactName: 'Test',
  contactEmail: 'test@example.net',
  contactMessage: 'Is the date free?',
};
async function open(t, database = ':memory:', overrides = {}) {
  const { app, db } = createApp({
    adminHash,
    database,
    production: false,
    proxyCount: 0,
    origin: '',
    ...overrides,
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    await new Promise((r) => server.close(r));
    db.close();
  }
  t.after(close);
  async function api(path, body, headers = {}, method = body ? 'POST' : 'GET') {
    const response = await fetch(base + '/api/' + path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    return {
      code: response.status,
      data: await response.json(),
      cookie: response.headers.get('set-cookie'),
    };
  }
  return { api, base, db, close };
}
test('calendar handles UTC boundaries, leap days and invalid zones', () => {
  const instant = new Date('2025-12-31T20:30:00Z');
  assert.equal(localDay('Asia/Kolkata', instant), '2026-01-01');
  assert.equal(localDay('America/New_York', instant), '2025-12-31');
  assert.equal(localDay('Fake/Zone'), null);
  assert.equal(calendarDate('2025-02-29'), false);
  assert.equal(calendarDate('2024-02-29'), true);
});
test('database persists both types of entry and duplicate retry has the same reference', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'celebrate-'));
  const path = join(dir, 'test.sqlite');
  // Windows requires all SQLite handles to close before deleting the test directory.
  let active;
  t.after(async () => {
    await active?.close();
    rmSync(dir, { recursive: true, force: true });
  });
  active = await open(t, path);
  const { api, close } = active;
  const first = await api('bookings', booking);
  assert.equal(first.code, 201);
  assert(first.data.saved);
  assert.match(first.data.ref, /^B-/);
  const second = await api('bookings', booking);
  assert.equal(second.code, 200);
  assert(second.data.duplicate);
  assert.equal(first.data.ref, second.data.ref);
  assert.equal((await api('enquiries', enquiry)).code, 201);
  await close();
  active = await open(t, path);
  const { db } = active;
  assert.equal(db.prepare('select count(*) as n from bookings').get().n, 1);
  assert.equal(db.prepare('select status from bookings').get().status, 'pending');
  assert.equal(db.prepare('select message from enquiries').get().message, enquiry.contactMessage);
});
test('invalid and automated requests cannot write rows', async (t) => {
  const { api, db, base } = await open(t);
  for (const patch of [
    { guestCount: 0 },
    { eventType: 'bad' },
    { phoneNumber: 'abc' },
    { eventDate: '2020-01-01' },
    { eventDate: '2099-02-29' },
    { timeZone: 'Fake/Zone' },
    { notes: 'x'.repeat(1501) },
  ]) {
    assert.equal((await api('bookings', { ...booking, ...patch })).code, 422);
  }
  assert.equal((await api('enquiries', { ...enquiry, contactEmail: 'wrong' })).code, 422);
  assert.equal((await api('enquiries', { ...enquiry, website: 'bot' })).code, 400);
  assert.equal((await api('bookings', booking, { origin: 'https://elsewhere.invalid' })).code, 403);
  assert.equal((await fetch(base + '/api/bookings', { method: 'POST', body: 'abc' })).status, 415);
  assert.equal((await api('enquiries', { ...enquiry, contactMessage: 'x'.repeat(23000) })).code, 413);
  assert.equal(db.prepare('select count(*) as n from bookings').get().n, 0);
  assert.equal(db.prepare('select count(*) as n from enquiries').get().n, 0);
});
test('rate limiting applies across both forms', async (t) => {
  const { api } = await open(t);
  for (let i = 0; i < 10; i++) await api('enquiries', enquiry);
  assert.equal((await api('bookings', booking)).code, 429);
});
test('failed insert rolls back without success or a stale duplicate marker', async (t) => {
  const expectedErrors = [];
  const { api, db } = await open(t, ':memory:', { logError: (...msg) => expectedErrors.push(msg) });
  db.exec(
    "CREATE TRIGGER fail BEFORE INSERT ON recent BEGIN SELECT RAISE(ABORT,'simulated storage failure'); END",
  );
  const response = await api('bookings', booking);
  assert.equal(response.code, 500);
  assert.equal(expectedErrors.length, 1);
  assert(!response.data.saved);
  assert.equal(db.prepare('SELECT count(*) n FROM bookings').get().n, 0);
  db.exec('DROP TRIGGER fail');
  assert.equal((await api('bookings', booking)).code, 201);
});
test('admin login, private list, CSRF, changes, stale edits and logout', async (t) => {
  const { api, base } = await open(t);
  for (const path of ['/.env', '/data/celebrate.sqlite', '/server.js'])
    assert.equal((await fetch(base + path)).status, 404);
  assert.equal((await api('admin/bookings')).code, 401);
  assert.equal((await api('admin/enquiries')).code, 401);
  assert.equal((await api('admin/login', { password: 'incorrect' })).code, 401);
  const login = await api('admin/login', { password });
  assert.equal(login.code, 200);
  assert.match(login.cookie, /HttpOnly/);
  assert.match(login.cookie, /SameSite=Strict/i);
  const cookie = login.cookie.split(';')[0];
  const headers = { cookie, 'x-csrf-token': login.data.csrf };
  assert.equal((await api('admin/session', undefined, { cookie })).data.csrf, login.data.csrf);
  await api('bookings', booking);
  await api('enquiries', enquiry);
  const list = await api('admin/bookings', undefined, headers);
  assert.equal(list.data.items[0].plan, 'custom');
  assert.equal(
    (await api('admin/enquiries', undefined, headers)).data.items[0].message,
    enquiry.contactMessage,
  );
  const change = {
    version: 1,
    status: 'confirmed',
    guests: 46,
    date: '2099-10-01',
    staffNote: 'Call first',
  };
  const update = (body, headers) => api('admin/bookings/1', body, headers, 'PATCH');
  assert.equal((await update(change, { cookie })).code, 403);
  assert.equal((await update({ ...change, status: 'bad' }, headers)).code, 422);
  assert.equal((await update({ ...change, date: '2000-01-01' }, headers)).code, 422);
  const saved = await update(change, headers);
  assert.equal(saved.code, 200);
  assert.equal(saved.data.status, 'confirmed');
  assert.equal(saved.data.guests, 46);
  assert.equal(saved.data.staffNote, 'Call first');
  assert.equal((await update(change, headers)).code, 409);
  assert.equal((await api('admin/logout', {}, headers)).code, 200);
  assert.equal((await api('admin/bookings', undefined, headers)).code, 401);
});
test('admin sign-in attempts are limited', async (t) => {
  const { api } = await open(t);
  for (let i = 0; i < 8; i++) assert.equal((await api('admin/login', {})).code, 401);
  assert.equal((await api('admin/login', { password })).code, 429);
});
test('public and admin HTML, local links, fonts and production headers', async (t) => {
  const origin = 'https://example.test';
  const { base, api } = await open(t, ':memory:', { production: true, origin });
  for (const page of ['/', '/admin']) {
    const response = await fetch(base + page);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-security-policy'), /script-src 'self'/);
    const doc = new JSDOM(await response.text(), { url: base + page });
    const d = doc.window.document;
    if (page === '/') {
      assert.equal(d.querySelector('link[rel=canonical]').href, origin + '/');
      assert.equal(
        d.querySelector('meta[property="og:image"]').content,
        origin + '/images/celebrate.webp',
      );
    } else assert.equal(response.headers.get('x-robots-tag'), 'noindex');
    const refs = new Set(
      [...d.querySelectorAll('[href],[src]')].map(
        (e) => e.getAttribute('href') || e.getAttribute('src'),
      ),
    );
    for (const ref of refs) {
      if (ref.startsWith('#')) assert(d.getElementById(ref.slice(1)), ref);
      else if (ref.startsWith('/')) assert.equal((await fetch(base + ref)).status, 200, ref);
      else assert.equal(ref, origin + '/');
    }
    doc.window.close();
  }
  const css = await (await fetch(base + '/style.css')).text();
  for (const ref of css.matchAll(/url\(["']?(\/fonts\/[^"')]+)/g))
    assert.equal((await fetch(base + ref[1])).status, 200);
  const login = await api('admin/login', { password }, { origin });
  assert.match(login.cookie, /Secure/);
});
test('admin screen signs in, edits a real row, renders enquiries as text and signs out', async (t) => {
  const { base, api, db } = await open(t);
  await api('bookings', booking);
  await api('enquiries', { ...enquiry, contactMessage: '<em>sample</em>' });
  const { window: w } = new JSDOM(await (await fetch(base + '/admin')).text(), {
    url: base + '/admin',
    runScripts: 'outside-only',
  });
  t.after(() => w.close());
  const d = w.document;
  const id = (x) => d.getElementById(x);
  let cookie = '';
  w.AbortSignal.timeout = AbortSignal.timeout;
  w.fetch = async (path, options) => {
    const res = await fetch(base + path, { ...options, headers: { ...options.headers, cookie } });
    if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    return res;
  };
  w.eval(await (await fetch(base + '/admin.js')).text());
  async function until(condition) {
    for (let i = 0; i < 180; i++) {
      if (condition()) return;
      await pause(15);
    }
    assert.fail('Timed out waiting for admin UI. ' + id('notice').textContent);
  }
  await pause(40);
  id('password').value = password;
  id('login').requestSubmit();
  await until(() => d.querySelector('.edit'));
  const form = d.querySelector('.edit');
  form.elements.namedItem('status').value = 'confirmed';
  form.elements.namedItem('staffNote').value = 'Local test';
  form.requestSubmit();
  await until(() => d.querySelector('.result').textContent === 'Changes saved.');
  assert.equal(db.prepare('SELECT status FROM bookings').get().status, 'confirmed');
  id('enquiries').click();
  await until(() => id('entries').textContent.includes('<em>sample</em>'));
  assert(!d.querySelector('#entries em'));
  id('logout').click();
  await until(() => id('board').hidden);
  assert.equal(id('entries').textContent, '');
});
