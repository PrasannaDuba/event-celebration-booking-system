# Celebrate • Event Celebration Booking System

**[Open the live demo](https://prasannaduba.github.io/event-celebration-booking-system/)**

Explore the gallery, choose a package and preview a booking or enquiry. The GitHub Pages demo keeps everything in your browser. Run the full app locally to save requests in SQLite and use the admin dashboard.

A full-stack booking request and enquiry website for weddings, birthdays, corporate events, anniversaries and custom celebrations. The browser uses plain HTML, CSS and JavaScript. Express serves those files and the API. Node's built-in SQLite driver keeps the records on disk. The project runs without a separate database installer or frontend build.

## Run locally

Install [Node.js](https://nodejs.org/) 24.14 or later with npm. Node 24 LTS is recommended. Extract the ZIP first. Open the folder containing `package.json` in VS Code, then choose **Terminal → New Terminal**. A network connection is needed for the first dependency installation.

```sh
npm ci
npm run setup
npm start
```

- **Save the generated admin password when setup prints it.** The application stores a salted password verifier in a local `.env` file. No shared password is included.
- Open [the website](http://127.0.0.1:3000/) or [the admin page](http://127.0.0.1:3000/admin) in your browser.
- Press Ctrl+C in the terminal to stop. Next time, run only `npm start`. Do not open the HTML file directly or with Live Server. Forms need the Express API.
- On Windows you can instead double-click `Start-Windows.cmd` after installing Node. It runs the first-time setup when needed, then starts the local app. Keep its terminal open. Use `npm.cmd` in place of `npm` if PowerShell does not allow npm scripts.
- For development, `npm run dev` uses port 4173. Both start commands accept a port override, for example `npm start -- --port 3001`.

## Try the complete workflow

1. Choose an event or package. It preselects that option on the booking form.
2. Enter test details, today or a future date, and the number of guests. Send the request. Save its reference. A request starts as **pending**.
3. Open **Admin** in the footer and sign in. Find the reference under **Bookings**. Change status, event date, guest count or internal notes and choose **Save changes**.
4. Try the contact form. Each message appears under **Enquiries**. Refresh the list after a new submission. Each page shows up to 20 recent entries.
5. Sign out, stop the process and restart it. Sign in again to check persistence.

The organiser reviews availability and contacts the customer separately. Saving a request alone does not reserve the date. Several requests may share a date. There is no automated pricing, payment collection, calendar locking, email or SMS delivery.

## What changed

- Inline field errors, local calendar checks, accessible descriptions and saved references replace hidden feedback and browser alerts. The date input refreshes at local midnight.
- The responsive interface retains blue and yellow. Inter and Fraunces are served locally. It includes a keyboard-friendly menu, a gallery dialog with previous/next and Escape, reduced motion, service and package selection, process steps and FAQ.
- SQLite transactions keep the request and duplicate marker together. Repeating identical data within two minutes returns the stored reference. Check the admin list before resending after a longer outage.
- Server checks cover input types, required fields, lengths, dates, guest counts, event types and packages. The public forms share a limit of ten attempts per IP in ten minutes, with a hidden spam field and a 20 KB JSON limit. These controls reduce spam but cannot block every bot.
- The admin API requires an eight-hour session, HTTP-only SameSite cookies and a CSRF token for changes. Eight login attempts per IP are allowed per 15 minutes. Concurrent edits return a conflict instead of silently overwriting each other. Refresh to see the latest data.
- Sessions and rate-limit counters are held in memory and reset on restart. Bookings and enquiries persist in SQLite. A single application process with persistent disk is the intended deployment.
- Page descriptions, semantic headings and Open Graph tags are included. Supplying `APP_ORIGIN` adds absolute sharing and canonical URLs. Admin pages are marked noindex.

## Project files

| Path | Purpose |
| --- | --- |
| `public/index.html`, `public/style.css`, `public/app.js` | Visitor website, interactions and submissions |
| `public/admin.html`, `public/admin.css`, `public/admin.js` | Sign-in, list views and booking editor |
| `public/images/` | Decorative WebP, logo and six labelled SVG placeholders |
| `public/fonts/` | Local variable fonts and their OFL licences |
| `server.js` | Express routes, session handling and request limits |
| `validation.js` | Input and calendar rules |
| `database.js` | SQLite schema, transactions, duplicate handling and updates |
| `setup.js`, `.env.example` | First setup and optional configuration |
| `tests/` | HTTP, database, user-interface and failure-path tests |
| `package.json`, `package-lock.json` | Scripts and pinned dependency tree |

## Replace the sample content

The original PDF contained code and screenshots with missing gallery images. The new gallery uses labelled illustrations. The decorative gift on the home page is generated artwork, not a client photo.

Before accepting public requests, edit `public/index.html`. Replace or remove the three placeholder reviews and the example email, phone and address in the contact disclosure. Confirm the provisional package names and descriptions, provide approved prices if available, and replace the six gallery sources with authorised photographs. Update captions, lightbox text in `public/app.js` and the labels that identify placeholders. If you change option values, update the corresponding lists in `validation.js`. No reviews, prices or addresses have been verified. Add your own privacy notice and retention policy before collecting customer information. Restart the server after changes to the home page.

## API

The frontend and API use the same origin. Send JSON for writes. Browser submissions include the local IANA time zone. If omitted, server local time is used. Guest count must be a positive integer up to 1,000,000, an input sanity limit rather than a venue capacity.

| Method and path | Purpose |
| --- | --- |
| POST /api/bookings | fullName, emailAddress, phoneNumber, eventType, eventDate (YYYY-MM-DD), guestCount, optional package, notes and timeZone |
| POST /api/enquiries | contactName, contactEmail, contactMessage |
| POST /api/admin/login | Exchange the password for a session cookie and CSRF token |
| GET /api/admin/session | Read the current session token for authenticated writes |
| GET /api/admin/bookings or /api/admin/enquiries | Read a private list, optionally using ?offset=20 |
| PATCH /api/admin/bookings/:id | Update status, date, guests, staffNote and version with the session cookie and X-CSRF-Token header |
| POST /api/admin/logout | Invalidate the session using the cookie and X-CSRF-Token header |

## Tests and quality

```sh
npm run check
npm test
npm audit --omit=dev
```

The tests use temporary databases and simulated form interactions. They do not modify your live database. They test local date boundaries, invalid data, storage errors, duplicate handling, spam limits, persistence after reopening SQLite, protected routes, admin edits and conflicts, keyboard handlers, static resources, SEO and submission feedback.

To audit the running home page, open a second terminal on a computer with Chrome installed. This optional command fetches Lighthouse and writes a local HTML report.

```sh
npx --yes lighthouse@13 http://127.0.0.1:3000/ --only-categories=performance,accessibility,best-practices,seo --output=html --output-path=./lighthouse.html --chrome-flags="--headless"
```

Aim for 90 or more per category. Also try narrow and wide screens, Tab through the forms, test Enter and Escape in the gallery and check the site with reduced motion enabled. Measure again on the deployed domain because hosting and network conditions affect scores.

## Deploy on a Node host with persistent storage

1. Use a Node 24 host or virtual machine with a writable persistent disk and HTTPS. Use one process. A static file host or ephemeral filesystem alone will lose data or omit the API.
2. Upload the source, lockfile and public folder. Exclude `node_modules`, `.env`, any database files and test data. Run `npm ci --omit=dev`.
3. Generate a separate password with `npm run setup` in a private production directory. Keep the password in a password manager. Retain the verifier as a protected `ADMIN_HASH` environment variable or keep the private `.env` outside the public directory at the project root. Never commit or share it.
4. Set the environment options below. Use the actual HTTPS origin, with no trailing slash or path. Configure the reverse proxy to forward traffic for both the site and /api to the same service.
5. Start with `npm start` under your process manager. Check the homepage, admin sign-in, one test request and persistence through a restart before accepting customer details.

| Setting | Deployment guidance |
| --- | --- |
| NODE_ENV | Set to `production` for HTTPS-only session cookies and transport headers. |
| APP_ORIGIN | Exact public HTTPS origin. Required in production. |
| DB_PATH | Absolute private path on the persistent volume, e.g. `/var/lib/celebrate/celebrate.sqlite`. The default for local use is `data/celebrate.sqlite`. |
| PORT | Defaults to 3000 for npm start. A host-supplied port is accepted. |
| HOST | Defaults to 127.0.0.1. Use 0.0.0.0 only if the container platform needs it, behind its protected ingress. |
| PROXY_HOPS | Defaults to 0. Use 1 only for a single trusted proxy that overwrites forwarded headers and prevents direct public connections to Node. |

Keep the database directory private. For a simple consistent backup, stop the process cleanly and copy the complete database directory to protected storage. Back up before replacing a deployment. For online backups use SQLite's backup tools. Test restore procedures before relying on them.

To rotate a local admin password, stop the app, move your existing `.env` to a private backup, then run `npm run setup` again. Restore any other configuration into the new file and restart. With hosted secrets, replace the previous verifier and restart. Keep the database directory in place.
