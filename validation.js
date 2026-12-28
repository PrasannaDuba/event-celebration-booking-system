export const types = ['wedding', 'birthday', 'corporate', 'anniversary', 'other'];
export const packages = ['', 'essentials', 'signature', 'custom'];
export const statuses = ['pending', 'confirmed', 'completed', 'cancelled'];

export function localDay(zone, now = new Date()) {
  if (typeof zone !== 'string' || !/^[A-Za-z0-9_+/-]{1,80}$/.test(zone)) return null;
  try {
    const fields = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    return ['year', 'month', 'day'].map((k) => fields.find((f) => f.type === k).value).join('-');
  } catch {
    return null;
  }
}
export function calendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
export function count(value) {
  return (
    ['string', 'number'].includes(typeof value) &&
    /^[1-9]\d{0,6}$/.test(String(value)) &&
    Number(value) <= 1000000
  );
}
export function checkSubmission(input, booking) {
  const errors = {};
  function read(key, max, optional = false, multiline = false) {
    const raw = input[key] ?? '';
    const txt = typeof raw === 'string' ? raw.trim() : '';
    const badControl = multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/ : /[\x00-\x1f\x7f]/;
    if (typeof raw !== 'string' || (!optional && !txt) || badControl.test(txt) || txt.length > max)
      errors[key] = 'Enter ' + (optional ? 'up to ' : '1 to ') + max + ' characters.';
    return txt;
  }
  const nameKey = booking ? 'fullName' : 'contactName';
  const emailKey = booking ? 'emailAddress' : 'contactEmail';
  const name = read(nameKey, 100);
  const email = read(emailKey, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors[emailKey] = 'Enter a valid email address.';
  const data = { name, email };
  if (booking) {
    const phone = read('phoneNumber', 32);
    if (!/^\+?[\d ()-]+$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g, '')))
      errors.phoneNumber = 'Enter a phone number with 7 to 15 digits.';
    if (!types.includes(input.eventType)) errors.eventType = 'Select an event type.';
    const today = localDay(input.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (!today || !calendarDate(input.eventDate) || input.eventDate < today)
      errors.eventDate = 'Choose today or a later date in your local calendar.';
    if (!count(input.guestCount))
      errors.guestCount = 'Enter a whole guest count between 1 and 1,000,000.';
    if (!packages.includes(input.package ?? '')) errors.package = 'Select a listed package.';
    Object.assign(data, {
      phone,
      event: input.eventType,
      date: input.eventDate,
      guests: errors.guestCount ? 0 : Number(input.guestCount),
      plan: input.package ?? '',
      notes: read('notes', 1500, true, true),
    });
  } else data.message = read('contactMessage', 2000, false, true);
  return { errors, data };
}
