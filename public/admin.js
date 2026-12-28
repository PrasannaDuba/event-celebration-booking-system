'use strict';
const $ = (id) => document.getElementById(id);
let csrf = '',
  view = 'bookings',
  offset = 0,
  generation = 0;
function notice(message = '', error = false, node = $('notice')) {
  node.classList.toggle('error', error);
  node.textContent = message;
}
function signedOut() {
  generation++;
  csrf = '';
  $('board').hidden = $('logout').hidden = true;
  $('entries').replaceChildren();
  $('login').hidden = false;
  $('login').reset();
  $('password').focus();
}
async function request(path, method = 'GET', payload) {
  const options = { method, cache: 'no-store', signal: AbortSignal.timeout(15000) };
  if (method !== 'GET') {
    options.headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };
    options.body = JSON.stringify(payload || {});
  }
  const res = await fetch('/api/admin/' + path, options);
  const data = await res.json();
  if (!res.ok) {
    if (res.status === 401 && csrf) {
      signedOut();
      notice('Your session ended. Sign in again.', true);
    }
    throw Error(data.error || 'Please try again.');
  }
  return data;
}
function text(parent, tag, value) {
  const el = document.createElement(tag);
  el.textContent = value;
  parent.append(el);
  return el;
}
function entry(item) {
  const article = document.createElement('article');
  const heading = text(article, 'h2', item.name + ' · ' + item.ref);
  text(article, 'p', 'Received ' + new Date(item.created).toLocaleString());
  text(article, 'p', [item.email, item.phone].filter(Boolean).join(' · '));
  if (view === 'enquiries') {
    text(article, 'p', item.message);
    return article;
  }
  heading.textContent += ' · ' + item.status;
  text(article, 'p', 'Event type — ' + item.event + ' · Package — ' + (item.plan || 'Undecided'));
  if (item.notes) text(article, 'p', 'Request notes — ' + item.notes);
  const form = $('edit').content.querySelector('form').cloneNode(true);
  form.setAttribute('aria-label', 'Update booking ' + item.ref);
  for (const name of ['status', 'date', 'guests', 'staffNote'])
    form.elements.namedItem(name).value = item[name];
  const result = form.querySelector('.result');
  form.addEventListener('input', () => notice('', false, result));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const changes = { ...Object.fromEntries(new FormData(form)), version: item.version };
    notice('Saving…', false, result);
    const inputs = Array.from(form.elements);
    inputs.forEach((el) => (el.disabled = true));
    try {
      const saved = await request('bookings/' + item.id, 'PATCH', changes);
      item.version = saved.version;
      heading.textContent = saved.name + ' · ' + saved.ref + ' · ' + saved.status;
      notice('Changes saved.', false, result);
    } catch (error) {
      notice(error.message, true, result);
    } finally {
      inputs.forEach((el) => (el.disabled = false));
    }
  });
  article.append(form);
  return article;
}
async function load() {
  const id = ++generation;
  $('login').hidden = true;
  $('board').hidden = $('logout').hidden = false;
  $('pager').hidden = true;
  $('entries').replaceChildren();
  $('title').textContent = $(view).textContent;
  for (const tab of ['bookings', 'enquiries']) $(tab).setAttribute('aria-pressed', String(view === tab));
  notice('Loading…');
  try {
    const { items, more } = await request(view + '?offset=' + offset);
    if (id !== generation) return;
    notice(items.length ? '' : 'No ' + view + ' yet.');
    $('entries').replaceChildren(...items.map(entry));
    $('pager').hidden = !offset && !more;
    $('previous').disabled = !offset;
    $('more').disabled = !more;
    $('page').textContent = 'Page ' + (1 + offset / 20);
    $('title').focus();
  } catch (error) {
    if (id === generation) notice(error.message, true);
  }
}
$('login').addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = $('login').querySelector('button');
  submit.disabled = true;
  try {
    const session = await request('login', 'POST', { password: $('password').value });
    csrf = session.csrf;
    $('login').reset();
    offset = 0;
    await load();
  } catch (error) {
    notice(error.message, true);
  } finally {
    submit.disabled = false;
  }
});
$('logout').onclick = async () => {
  try {
    await request('logout', 'POST');
    signedOut();
    notice('Signed out.');
  } catch (error) {
    notice(error.message, true);
  }
};
for (const tab of ['bookings', 'enquiries'])
  $(tab).onclick = () => {
    view = tab;
    offset = 0;
    load();
  };
$('refresh').onclick = load;
$('previous').onclick = () => {
  offset = Math.max(0, offset - 20);
  load();
};
$('more').onclick = () => {
  offset += 20;
  load();
};
window.addEventListener('pageshow', async (event) => {
  if (event.persisted) {
    location.reload();
    return;
  }
  try {
    csrf = (await request('session')).csrf;
    await load();
  } catch {
    /* A fresh visit normally has no session. */
  }
});
