import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const folder = new URL('../public/', import.meta.url);
const html = readFileSync(new URL('index.html', folder), 'utf8');
function dom(t) {
  const { window } = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost:3000' });
  t.after(() => window.close());
  const d = window.document;
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  window.AbortSignal.timeout = AbortSignal.timeout;
  const code = d.querySelector('script[src="/app.js"]')
    ? readFileSync(new URL('app.js', folder), 'utf8')
    : d.querySelector('script').textContent;
  window.eval(code);
  return {
    window,
    d,
    by: (id) => d.getElementById(id),
    all: (selector) => [...d.querySelectorAll(selector)],
  };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));
test('public controls, fragment targets, six images, dialog keys and package choices', (t) => {
  const { window: w, d, by, all } = dom(t);
  assert.equal(new Set(all('[id]').map((el) => el.id)).size, all('[id]').length);
  for (const a of all('a[href^="#"]')) assert(by(a.hash.slice(1)));
  for (const item of all('[aria-describedby]'))
    for (const id of item.getAttribute('aria-describedby').split(' ')) assert(by(id));
  for (const item of all('img[src],link[href^="/"],script[src]')) {
    const src = item.getAttribute('src') || item.getAttribute('href');
    assert(existsSync(new URL(src.slice(1), folder)), src);
  }
  by('menu').click();
  assert.equal(by('menu').getAttribute('aria-expanded'), 'true');
  d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' }));
  assert.equal(by('menu').getAttribute('aria-expanded'), 'false');
  all('[data-event]')[1].click();
  all('[data-package]')[0].click();
  assert.equal(by('eventType').value, 'birthday');
  assert.equal(by('package').value, 'essentials');
  assert.equal(all('.gallery-item').length, 6);
  all('.gallery-item')[0].click();
  assert(by('lightbox').open);
  by('lightbox').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowLeft' }));
  assert(by('large').src.endsWith('event-6.svg'));
  by('next').click();
  assert(by('large').src.endsWith('event-1.svg'));
  d.querySelector('.close').click();
  assert(!by('lightbox').open);
});
for (const [id, values] of [
  [
    'bookingForm',
    {
      fullName: 'A Test',
      emailAddress: 'a@example.org',
      phoneNumber: '+91 1234567890',
      eventType: 'birthday',
      eventDate: '2099-11-15',
      guestCount: '20',
    },
  ],
  [
    'contactForm',
    { contactName: 'A Test', contactEmail: 'a@example.org', contactMessage: 'Event question' },
  ],
]) {
  test(id + ' validates, retains failures and waits for a confirmed save', async (t) => {
    const { window: w, by } = dom(t);
    const form = by(id);
    const status = form.querySelector('.success-message');
    let calls = 0;
    w.fetch = async () => {
      calls++;
      throw Error('offline');
    };
    form.requestSubmit();
    assert.equal(calls, 0);
    assert.equal(form.querySelectorAll('[aria-invalid=true]').length, Object.keys(values).length);
    for (const [key, value] of Object.entries(values)) by(key).value = value;
    form.requestSubmit();
    await tick();
    assert.equal(calls, 1);
    assert.match(status.textContent, /No confirmation/);
    assert.equal(by(Object.keys(values)[0]).value, 'A Test');
    w.fetch = async () => Response.json({ error: 'Save failed' }, { status: 500 });
    form.requestSubmit();
    await tick();
    assert.equal(status.textContent, 'Save failed');
    w.fetch = async () => Response.json({});
    form.requestSubmit();
    await tick();
    assert.match(status.textContent, /could not verify/);
    let finish;
    w.fetch = () =>
      new Promise((resolve) => {
        finish = resolve;
      });
    form.requestSubmit();
    assert.equal(status.textContent, '');
    assert(form.querySelector('[type=submit]').disabled);
    finish(Response.json({ saved: true, ref: 'B-EXAMPLE' }));
    await tick();
    assert.match(status.textContent, /saved.*B-EXAMPLE/);
    assert.equal(by(Object.keys(values)[0]).value, '');
    assert(!form.querySelector('[type=submit]').disabled);
  });
}
