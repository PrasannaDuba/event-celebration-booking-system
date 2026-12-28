import express from 'express';
import { readFileSync } from 'node:fs';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { resolve, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './database.js';
import { checkSubmission, statuses, calendarDate, count } from './validation.js';

const derive = promisify(scrypt);
const root = fileURLToPath(new URL('.', import.meta.url));
const assets = resolve(root, 'public');
const sessionTime = 8 * 60 * 60 * 1000;
function limiter(limit, minutes, message) {
  return rateLimit({
    windowMs: minutes * 60000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: message },
  });
}
export function createApp({
  database = process.env.DB_PATH || resolve(root, 'data/celebrate.sqlite'),
  adminHash = process.env.ADMIN_HASH,
  production = process.env.NODE_ENV === 'production',
  origin = process.env.APP_ORIGIN,
  proxyCount = process.env.PROXY_HOPS || '0',
  logError = console.error,
} = {}) {
  if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(adminHash ?? ''))
    throw Error('Missing or invalid ADMIN_HASH. Run npm run setup first.');
  if (production && (!origin || !origin.startsWith('https://')))
    throw Error('Set APP_ORIGIN to your public HTTPS origin for production.');
  if (origin && new URL(origin).origin !== origin)
    throw Error('APP_ORIGIN needs a scheme and host without a path or trailing slash.');
  if (!/^\d{1,2}$/.test(String(proxyCount))) throw Error('Invalid PROXY_HOPS');
  const loc = relative(assets, resolve(database));
  if (database !== ':memory:' && !loc.startsWith('..' + sep) && !isAbsolute(loc))
    throw Error('The database must be outside public/.');
  const [salt, hash] = adminHash.split(':');
  const store = openStore(database);
  const sessions = new Map();
  const app = express();
  app.disable('x-powered-by');
  if (Number(proxyCount) > 0) app.set('trust proxy', Number(proxyCount));
  app.use(
    helmet({
      strictTransportSecurity: production ? undefined : false,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'none'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          fontSrc: ["'self'"],
          imgSrc: ["'self'"],
          objectSrc: ["'none'"],
          upgradeInsecureRequests: production ? [] : null,
        },
      },
    }),
  );
  app.use(
    '/api',
    (req, res, next) => {
      res.set('Cache-Control', 'no-store');
      if (req.method === 'GET') return next();
      if (!req.is('application/json')) return res.status(415).json({ error: 'Send JSON data.' });
      // Browser writes must come from the same origin. No CORS exceptions.
      if (
        (req.get('sec-fetch-site') && !['same-origin', 'none'].includes(req.get('sec-fetch-site'))) ||
        (req.get('origin') && req.get('origin') !== (origin || req.protocol + '://' + req.get('host')))
      )
        return res.status(403).json({ error: 'Please submit from the original website.' });
      next();
    },
    express.json({ limit: '20kb', inflate: false }),
    (req, res, next) => {
      if (req.method !== 'GET' && (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)))
        return res.status(400).json({ error: 'Expected a JSON object.' });
      next();
    },
  );
  const submissions = limiter(10, 10, 'Too many requests. Please try again in ten minutes.');
  for (const path of ['bookings', 'enquiries']) {
    const booking = path === 'bookings';
    app.post('/api/' + path, submissions, (req, res) => {
      if (req.body.website) return res.status(400).json({ error: 'Unable to accept this submission.' });
      const { data, errors } = checkSubmission(req.body, booking);
      if (Object.keys(errors).length)
        return res.status(422).json({ error: 'Check the highlighted fields.', fields: errors });
      const result = store.save(booking, data);
      res.status(result.duplicate ? 200 : 201).json({ saved: true, ...result });
    });
  }
  const cookieOptions = { path: '/api/admin', sameSite: 'strict', httpOnly: true, secure: production };
  const cookieName = 'celebrate_session';
  function sessionId(req) {
    return req.get('cookie')?.match(/(?:^|;\s*)celebrate_session=([0-9a-f]{64})(?:;|$)/)?.[1];
  }
  function prune() {
    const now = Date.now();
    for (const [key, value] of sessions) if (value.until <= now) sessions.delete(key);
  }
  app.post(
    '/api/admin/login',
    limiter(8, 15, 'Too many sign-in attempts. Wait fifteen minutes.'),
    async (req, res) => {
      const password = req.body.password;
      if (
        typeof password !== 'string' ||
        password.length < 1 ||
        password.length > 256 ||
        !timingSafeEqual(await derive(password, salt, 64), Buffer.from(hash, 'hex'))
      )
        return res.status(401).json({ error: 'Incorrect password.' });
      prune();
      sessions.delete(sessionId(req));
      const sid = randomBytes(32).toString('hex');
      const csrf = randomBytes(24).toString('hex');
      sessions.set(sid, { csrf, until: Date.now() + sessionTime });
      res.cookie(cookieName, sid, { ...cookieOptions, maxAge: sessionTime }).json({ csrf });
    },
  );
  app.use('/api/admin', (req, res, next) => {
    prune();
    const entry = sessions.get(sessionId(req));
    if (!entry) return res.status(401).json({ error: 'Sign in to access this page.' });
    if (req.method !== 'GET' && req.get('x-csrf-token') !== entry.csrf)
      return res.status(403).json({ error: 'Please reload and try again.' });
    res.locals.csrf = entry.csrf;
    next();
  });
  app.get('/api/admin/session', (req, res) => res.json({ csrf: res.locals.csrf }));
  app.post('/api/admin/logout', (req, res) => {
    sessions.delete(sessionId(req));
    res.clearCookie(cookieName, cookieOptions).json({ signedOut: true });
  });
  for (const path of ['bookings', 'enquiries']) {
    app.get('/api/admin/' + path, (req, res) => {
      const offset = Number(req.query.offset ?? 0);
      if (!Number.isSafeInteger(offset) || offset < 0)
        return res.status(400).json({ error: 'Invalid page.' });
      res.json(store.list(path === 'bookings', offset));
    });
  }
  app.patch('/api/admin/bookings/:id', (req, res) => {
    const id = Number(req.params.id);
    const { status, date, guests, staffNote, version } = req.body;
    if (
      !Number.isSafeInteger(id) ||
      id < 1 ||
      !Number.isSafeInteger(version) ||
      version < 1 ||
      !statuses.includes(status) ||
      !calendarDate(date) ||
      !count(guests) ||
      typeof staffNote !== 'string' ||
      staffNote.length > 1500
    )
      return res.status(422).json({ error: 'Check status, event date, guest count and notes.' });
    const prev = store.db.prepare('SELECT date FROM bookings WHERE id=?').get(id);
    if (!prev) return res.status(404).json({ error: 'Booking not found.' });
    if (date !== prev.date && date < new Intl.DateTimeFormat('sv-SE').format(new Date()))
      return res.status(422).json({ error: 'Pick today or a later date to reschedule.' });
    const result = store.update(id, {
      status,
      date,
      guests: Number(guests),
      staffNote: staffNote.trim(),
      version,
    });
    if (!result)
      return res
        .status(409)
        .json({ error: 'Another update was saved. Refresh the list and try again.' });
    res.json(result);
  });
  app.use('/api', (req, res) => res.status(404).json({ error: 'Route not found.' }));
  app.get(['/admin', '/admin.html'], (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    res.sendFile(resolve(assets, 'admin.html'));
  });
  // Emit absolute metadata only when a verified deployment origin is configured.
  const socialTags = origin
    ? '<link rel="canonical" href="' +
      origin +
      '/"><meta property="og:url" content="' +
      origin +
      '/"><meta property="og:image" content="' +
      origin +
      '/images/celebrate.webp">'
    : '';
  const home = readFileSync(resolve(assets, 'index.html'), 'utf8').replace(
    '<!-- Deployment metadata -->',
    socialTags,
  );
  app.get(['/', '/index.html'], (_req, res) => res.type('html').send(home));
  app.use(
    express.static(assets, {
      dotfiles: 'ignore',
      setHeaders(res, file) {
        if (/\.(woff2|webp|svg)$/.test(file)) res.set('Cache-Control', 'public, max-age=604800');
      },
    }),
  );
  app.use((req, res) => res.status(404).type('txt').send('Page not found.'));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.status >= 400 && err.status < 500)
      return res
        .status(err.status)
        .json({ error: err.status === 413 ? 'Request too large.' : 'Invalid request.' });
    logError('Request failed:', err.code || err.name);
    res.status(500).json({ error: 'The server could not complete your request. Please try again.' });
  });
  return { app, db: store.db };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const { app, db } = createApp();
  function option(flag) {
    const args = process.argv.slice(2);
    const idx = args.lastIndexOf(flag);
    return (
      (idx >= 0 && !args[idx + 1]?.startsWith('-') ? args[idx + 1] : undefined) ||
      args.find((arg) => arg.startsWith(flag + '='))?.slice(flag.length + 1)
    );
  }
  const port = Number(
    option('--port') || process.env.PORT || (process.env.npm_lifecycle_event === 'dev' ? 4173 : 3000),
  );
  const host = option('--host') || process.env.HOST || '127.0.0.1';
  const server = app.listen(port, host, () =>
    console.log('Celebrate listening on http://' + host + ':' + port),
  );
  function close() {
    server.close(() => db.close());
  }
  process.once('SIGTERM', close);
  process.once('SIGINT', close);
}
