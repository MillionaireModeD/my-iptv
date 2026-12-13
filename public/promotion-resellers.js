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

export const creditPromotions = Object.freeze([
 {id:'discount20',title:'20% OFF',subject:'Exclusive reseller offer — 20% OFF',discount:20,body:'Hello [Reseller Name],\n\nGet 20% OFF your next eligible IPTV credit purchase with INTPROTO-TV.\n\nWholesale credit packages, competitive reseller pricing and professional reseller support. Contact us for available packages and promotional conditions.\n\n[Website]'},
 {id:'discount30',title:'30% OFF',subject:'Special credit promotion — 30% OFF',discount:30,body:'Hello [Reseller Name],\n\nEnjoy 30% OFF selected reseller credit packages during our limited-time promotion. Contact us for package prices and availability.\n\n[Website]'},
 {id:'bonus',title:'Bonus Credits',subject:'Buy more — get bonus credits',body:'Hello [Reseller Name],\n\nPurchase an eligible wholesale credit package and receive additional bonus credits.\nCredit package: [Credit Quantity]\nBonus: [Bonus Credits]\nPromotional price: [Promotional Price]\n\n[Website]'},
 {id:'trial',title:'Free Reseller Trial',subject:'Test before you buy',body:'Hello [Reseller Name],\n\nRequest an available reseller trial before purchasing your credit package. Contact us for trial availability, wholesale pricing and panel information.\n\n[Website]'},
 {id:'vip',title:'VIP Reseller Promotion',subject:'VIP wholesale credit offer',body:'Hello [Reseller Name],\n\nWe offer special wholesale pricing for high-volume resellers and long-term business partners. Contact us for a personalized credit package.\n\n[Website]'}
].map(t=>Object.freeze({...t,approved:false,enabled:false})));
export function personalizeCreditPromotion(template, variables) {
 return String(template.body || '').replace(/\[([^\]]+)\]/g,(match,key)=>Object.hasOwn(variables,key)?String(variables[key]):match);
}
const htmlEscape = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function creditPromotionHtml(template, variables) {
 const body=personalizeCreditPromotion(template,variables);
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#edf5f7;font-family:Arial,sans-serif"><div style="max-width:600px;margin:24px auto;background:white;border-radius:12px;overflow:hidden"><div style="padding:28px;background:#102b39;color:white"><small>INTPROTO-TV | RESELLER PROGRAM</small><h1>'+htmlEscape(template.subject)+'</h1></div><div style="padding:24px;line-height:1.6;color:#172b34">'+htmlEscape(body).replace(/\n/g,'<br>')+'<p><a href="https://intproto-tv.store" style="display:inline-block;background:#087f98;color:white;padding:12px 20px;border-radius:8px;text-decoration:none">Explore credit packages</a></p><p style="font-size:12px">Subject to approved offer conditions. Reply to opt out of future promotions.</p></div></div></body></html>';
}
