export const resellerStatuses = Object.freeze(['Pending','Accepted','Refused','On trial','Removed']);
export function normalizeResellerPhone(value) {
  const raw = String(value || '').trim();
  const phone = raw.replace(/[\s().-]/g, '');
  if (!/^\+[1-9]\d{6,14}$/.test(phone)) throw new Error('Use international phone format');
  return phone;
}
export function createResellerLead(input, now = new Date().toISOString()) {
  const phone = normalizeResellerPhone(input.phone);
  const name = String(input.name || '').trim().slice(0, 150);
  const source = new URL(String(input.source || ''));
  if (!name || source.protocol !== 'https:' || source.username || source.password) throw new Error('Business name and public HTTPS source required');
  return { phone, name, source: source.href, country: String(input.country || '').slice(0,80), panel: String(input.panel || '').slice(0,100), status: 'Pending', createdAt: now, updatedAt: now };
}
export function changeResellerStatus(lead, status, now = new Date().toISOString()) {
  if (!resellerStatuses.includes(status)) throw new Error('Invalid status');
  if (lead.status === 'Removed' && status !== 'Removed') throw new Error('Removed contacts are suppressed');
  return {...lead, status, updatedAt: now};
}
