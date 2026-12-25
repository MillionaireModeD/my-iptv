export const resellerStatuses = Object.freeze(['Pending', 'Accepted', 'Refused', 'On trial', 'Removed']);
export function normalizeResellerPhone(value) {
  const raw = String(value || '').trim();
  const phone = raw.replace(/[\s().-]/g, '');
  if (!/^\+[1-9]\d{6,14}$/.test(phone)) throw new Error('Use international phone format');
  return phone;
}
export function createResellerLead(input, now = new Date().toISOString()) {
  const phone = normalizeResellerPhone(input.phone);
  const name = String(input.name || '')
    .trim()
    .slice(0, 150);
  const source = new URL(String(input.source || ''));
  if (!name || source.protocol !== 'https:' || source.username || source.password)
    throw new Error('Business name and public HTTPS source required');
  return {
    phone,
    name,
    source: source.href,
    country: String(input.country || '').slice(0, 80),
    panel: String(input.panel || '').slice(0, 100),
    status: 'Pending',
    createdAt: now,
    updatedAt: now,
  };
}
export function changeResellerStatus(lead, status, now = new Date().toISOString()) {
  if (!resellerStatuses.includes(status)) throw new Error('Invalid status');
  if (lead.status === 'Removed' && status !== 'Removed') throw new Error('Removed contacts are suppressed');
  return { ...lead, status, updatedAt: now };
}

export const creditPromotions = Object.freeze(
  [
    [
      'discount20',
      '20% OFF',
      '🔥 EXCLUSIVE RESELLER OFFER — [Discount]% OFF',
      `Get [Discount]% OFF your next eligible IPTV credit purchase with INTPROTO-TV.

✅ Wholesale credit packages
✅ Competitive reseller pricing
✅ Professional reseller support

Contact us for available packages and promotional conditions.`,
      20,
    ],
    [
      'discount30',
      '30% OFF',
      '🚀 SPECIAL CREDIT PROMOTION — [Discount]% OFF',
      `Enjoy [Discount]% OFF selected reseller credit packages during our limited-time promotion.

Reduce your credit costs and increase your potential profit margins.

Contact us for package prices and availability.`,
      30,
    ],
    [
      'bonus',
      'Bonus Credits',
      '🎁 BUY MORE — GET BONUS CREDITS',
      `Purchase an eligible wholesale credit package and receive additional bonus credits.

💳 Credit package: [Credit Quantity]
🎁 Bonus: [Bonus Credits]
💰 Promotional price: [Price]

Contact us to discover the available offers.`,
    ],
    [
      'trial',
      'Free Reseller Trial',
      '⚡ TEST BEFORE YOU BUY',
      `Interested in discovering our IPTV reseller service?

Request an available reseller trial before purchasing your credit package.

Contact us for trial availability, wholesale pricing and panel information.`,
    ],
    [
      'vip',
      'VIP Reseller Promotion',
      '💎 VIP WHOLESALE CREDIT OFFER',
      `We offer special wholesale pricing for high-volume resellers and long-term business partners.

Contact us for a personalized credit package based on your requirements.`,
    ],
  ].map(([id, title, subject, text, discount]) =>
    Object.freeze({
      id,
      title,
      subject,
      discount: discount || '',
      body: subject + '\n\nHello [Reseller Name],\n\n' + text + '\n\n🌐 [Website]',
      approved: false,
      enabled: false,
    }),
  ),
);
export function personalizeCreditPromotion(template, variables) {
  return String(template.body || '').replace(/\[([^\]]+)\]/g, (match, key) =>
    Object.hasOwn(variables, key) ? String(variables[key]) : match,
  );
}
const htmlEscape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const resellerLinks = ['https://intproto-tv.com/reseller/', 'https://intproto-tv.store/support', 'https://intproto-tv.store/freetrial'];
const linkLabels = {
  en: ['Reseller packages', 'Contact support', 'Request a free trial'],
  fr: ['Offres revendeurs', 'Contacter le support', 'Demander un essai gratuit'],
  es: ['Paquetes para distribuidores', 'Contactar con soporte', 'Solicitar una prueba gratuita'],
  ar: ['باقات الموزعين', 'تواصل مع الدعم', 'اطلب تجربة مجانية'],
};
function offerText(t,c,lang) {
  const body = lang === 'en' ? t.body : t[lang];
  if (!body) return '';
  const values = Object.fromEntries(Object.entries(variables(t,c)).filter(([,v])=>v!==undefined && v!=='' && v!==null));
  return personalizeCreditPromotion({body:body.replace(/(?:🌐\s*)?\[Website\]\s*$/u,'')},values).trim();
}
export function creditMail(t, c, lang = 'en', unsubscribe = '') {
  const message = renderOffer(t, c, lang).trim();
  const lines = offerText(t,c,lang).split('\n');
  const subject = (lines.length > 1 && lines[0].length < 140 ? lines.shift() : t.title)
    .replace(/[\r\n]/g, ' ')
    .trim();
  const body = lines.join('\n').trim();
  const html = creditPromotionHtml({ subject, body, customer:t.customer }, {}, lang, unsubscribe);
  return { subject, html, message };
}
export function creditPromotionHtml(template, values, lang = 'en', unsubscribe = '') {
  const body = personalizeCreditPromotion(template, values);
  const opt = template.customer && lang==='en' ? 'Unsubscribe from subscription offers' : {en:'Unsubscribe from credit offers',fr:'Se désabonner des offres',ar:'إلغاء الاشتراك في العروض',es:'Cancelar la suscripción'}[lang];
  const buttons = (template.customer ? resellerLinks.slice(1) : resellerLinks).map((url,i)=>`<a href="${url}" style="display:inline-block;margin:4px 4px 4px 0;background:${i===0?'#087f98':'#102b39'};color:white;padding:12px 16px;border-radius:8px;text-decoration:none">${linkLabels[lang][i+(template.customer?1:0)]}</a>`).join(' ');
  return `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
  <body style="margin:0;background:#edf5f7;font-family:Arial,sans-serif;padding:14px">
  <table role="presentation" width="100%" align="center" cellpadding="0" cellspacing="0" style="max-width:600px;background:white;border-radius:16px;overflow:hidden">
  <tr><td style="padding:26px;background:#102b39;color:white;border-bottom:4px solid #18b8c9">
  <img src="https://intproto-tv.store/logo.png" alt="INTPROTO-TV" width="80" style="display:block;margin-bottom:16px;border-radius:50%">
  <small style="color:#6de4e9">INTPROTO-TV · ${template.customer?"SUBSCRIPTION OFFERS":"RESELLER PROGRAM"}</small>
  <h1 style="font-size:24px;line-height:1.25;margin:14px 0 0">${htmlEscape(template.subject)}</h1></td></tr>
  <tr><td style="padding:24px;line-height:1.6;color:#172b34;overflow-wrap:anywhere">
  ${htmlEscape(body).replace(/\n/g, '<br>')}
  <p>${buttons}</p>
  <p style="font-size:12px;color:#526779">${unsubscribe ? '<a style="color:#076579" href="https://intproto-tv.store/#unsub=' + (template.customer?'cp-':'pr-') + encodeURIComponent(unsubscribe) + '">' + opt + '</a>' : 'Reply to opt out of future promotions.'}</p>
  </td></tr></table></body></html>`;
}

export const promotionPermissions = {
  view: 'View reseller contacts',
  add: 'Add reseller contacts',
  edit: 'Edit reseller contacts',
  status: 'Change reseller status',
  prepare: 'Prepare promotions',
  contact: 'Contact opted-in resellers',
  trials: 'Manage reseller trials',
  export: 'Export reseller contacts',
  stats: 'View promotion statistics',
  remove: 'Remove reseller contacts',
};
export const bangkok = (ms = Date.now()) => new Date(ms + 7 * 3600000).toISOString().slice(0, 10);
export const languages = { en: 'English', fr: 'French', ar: 'Arabic', es: 'Spanish' };
export const initialPromotions = () => ({
  leads: [],
  templates: structuredClone(creditPromotions),
  history: [],
  revision: 0,
  research: true,
  runs: [],
});
export const variables = (t, c) => ({
  'Reseller Name': c.name,
  'Customer Name': c.name,
  Country: c.country,
  'Panel Name': c.panel,
  'Credit Quantity': t.quantity,
  'Original Price': t.original,
  'Promotional Price': t.price,
  Price: t.price,
  Discount: t.discount,
  'Bonus Credits': t.bonus,
  'Trial Duration': t.duration,
  'Expiration Date': t.end,
  Website: t.customer ? 'https://intproto-tv.store/' : resellerLinks[0],
  'WhatsApp Number': c.whatsapp,
});
export function renderOffer(t, c, lang = 'en') {
  const text = offerText(t,c,lang);
  if (!text) return '';
  const links = resellerLinks.map((url,i)=>(t.customer && i===0)||text.includes(url)?'':linkLabels[lang][i]+' · '+url).filter(Boolean);
  return [text,links.join('\n')].join('\n\n').trim();
}
export function eligible(t, c, day = bangkok()) {
  return (
    t.enabled &&
    t.approved &&
    (!t.start || t.start <= day) &&
    (!t.end || day <= t.end) &&
    (!t.panels ||
      (t.panels
        .toLowerCase()
        .split(',')
        .map((p) => p.trim())
        .includes((c.panel || '').toLowerCase()) &&
        !!c.panel))
  );
}
