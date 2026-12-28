'use strict';
const menu = document.getElementById('menu');
const links = document.getElementById('navlinks');
function menuState(open) {
  menu.setAttribute('aria-expanded', String(open));
  links.classList.toggle('open', open);
}
menu.addEventListener('click', () => menuState(menu.getAttribute('aria-expanded') !== 'true'));
document.addEventListener('click', (event) => {
  if (!menu.contains(event.target)) menuState(false);
});
document.addEventListener('focusin', (event) => {
  if (!event.target.closest('nav')) menuState(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
    menuState(false);
    menu.focus();
  }
});
window.addEventListener('resize', () => menuState(false));
for (const link of document.querySelectorAll('[data-event],[data-package]')) {
  link.addEventListener('click', () => {
    if (document.getElementById('bookingForm').dataset.sending) return;
    const field = document.getElementById(link.dataset.event ? 'eventType' : 'package');
    field.value = link.dataset.event || link.dataset.package;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const modal = document.getElementById('lightbox');
const photos = [...document.querySelectorAll('.gallery-item')];
let current = 0;
function showPhoto(n) {
  current = (n + photos.length) % photos.length;
  const item = photos[current];
  document.getElementById('large').src = item.querySelector('img').src;
  document.getElementById('light-caption').textContent =
    item.querySelector('span').textContent + ' · Placeholder ' + (current + 1) + ' of ' + photos.length;
}
photos.forEach((item, n) =>
  item.addEventListener('click', () => {
    showPhoto(n);
    modal.showModal();
  }),
);
modal.querySelector('.close').addEventListener('click', () => modal.close());
modal.addEventListener('click', (e) => {
  if (e.target === modal) modal.close();
});
modal.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') showPhoto(current - 1);
  if (e.key === 'ArrowRight') showPhoto(current + 1);
});
document.getElementById('prev').addEventListener('click', () => showPhoto(current - 1));
document.getElementById('next').addEventListener('click', () => showPhoto(current + 1));
const $ = (id) => document.getElementById(id);
function localToday(date = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  return [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-');
}
function syncDate() {
  $('eventDate').min = localToday();
}
syncDate();
$('eventDate').addEventListener('focus', syncDate);
window.addEventListener('pageshow', syncDate);
document.addEventListener('visibilitychange', syncDate);
function refreshAtMidnight() {
  const next = new Date();
  next.setHours(24, 0, 0, 50);
  setTimeout(() => {
    syncDate();
    refreshAtMidnight();
  }, next - Date.now());
}
refreshAtMidnight();
function fieldMessage(input) {
  const value = input.value.trim();
  if (!value) return input.type === 'select-one' ? 'Choose an option.' : 'Please fill out this field.';
  if (
    input.type === 'email' &&
    (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) || input.validity.typeMismatch)
  )
    return 'Enter a valid email address.';
  if (
    input.type === 'tel' &&
    (!/^\+?[\d ()-]+$/.test(value) || !/^\d{7,15}$/.test(value.replace(/\D/g, '')))
  )
    return 'Enter a phone number with 7 to 15 digits.';
  if (input.type === 'date' && value < localToday()) return 'Choose today or a future date.';
  if (input.type === 'number' && (!/^[1-9]\d*$/.test(value) || +value > 1000000))
    return 'Enter a whole number from 1 to 1,000,000.';
  return '';
}
function mark(input, error) {
  $('error-' + input.id).textContent = error;
  if (error) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}
for (const form of [$('bookingForm'), $('contactForm')]) {
  const status = form.querySelector('.success-message');
  status.tabIndex = -1;
  form.querySelector('[type=submit]').disabled = false;
  form.addEventListener('input', (event) => {
    status.textContent = '';
    if (!event.target.required && event.target.hasAttribute('aria-invalid')) mark(event.target, '');
  });
  const inputs = [...form.querySelectorAll('[required]')];
  for (const input of inputs)
    input.addEventListener('input', () => {
      if (input.hasAttribute('aria-invalid')) mark(input, fieldMessage(input));
    });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (form.dataset.sending) return;
    syncDate();
    status.textContent = '';
    for (const input of inputs) mark(input, fieldMessage(input));
    const invalid = form.querySelector('[aria-invalid="true"]');
    if (invalid) {
      invalid.focus();
      return;
    }
    const data = Object.fromEntries(new FormData(form));
    data.timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const button = form.querySelector('[type=submit]');
    const label = button.value;
    form.dataset.sending = 'yes';
    status.classList.remove('failed');
    button.value = 'Sending…';
    form.setAttribute('aria-busy', 'true');
    const controls = Array.from(form.elements);
    controls.forEach((el) => (el.disabled = true));
    let focusField;
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(15000),
      });
      const body = await response.json();
      if (!response.ok || body.saved !== true || !body.ref) {
        for (const [key, error] of Object.entries(body.fields || {})) {
          const node = form.elements.namedItem(key);
          if (node && $('error-' + node.id)) {
            mark(node, error);
            focusField ??= node;
          }
        }
        status.classList.add('failed');
        status.textContent = body.error || 'We could not verify the save. Please try again.';
        return;
      }
      form.reset();
      syncDate();
      const kind = form.id === 'bookingForm' ? 'Booking request' : 'Enquiry';
      status.textContent =
        kind +
        (body.duplicate ? ' already saved.' : ' saved.') +
        ' Reference ' +
        body.ref +
        '.' +
        (kind === 'Booking request' ? ' Your date is pending confirmation.' : '');
    } catch {
      status.classList.add('failed');
      status.textContent =
        'No confirmation received. Check your connection, then try again. Your entries are still here.';
    } finally {
      controls.forEach((el) => (el.disabled = false));
      delete form.dataset.sending;
      form.removeAttribute('aria-busy');
      button.value = label;
      (focusField || status).focus();
    }
  });
}
