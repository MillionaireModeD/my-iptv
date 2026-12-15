import {
  bangkok,
  creditMail,
  createResellerLead,
  normalizeResellerPhone,
  changeResellerStatus,
  eligible,
  renderOffer,
  languages,
} from '../public/promotion-resellers.js';

const id = () => crypto.randomUUID();
function check(ok, msg = 'Invalid input') {
  if (!ok) throw Error(msg);
}
function clean(value, n = 200) {
  const s = String(value ?? '').trim();
  check(s.length <= n && !s.includes('\0'), 'Text too long or invalid');
  return s;
}
function date(value) {
  const s = clean(value, 10);
  check(
    !s ||
      (/^\d{4}-\d\d-\d\d$/.test(s) &&
        Number.isFinite(Date.parse(s)) &&
        new Date(s).toISOString().startsWith(s)),
    'Invalid date',
  );
  return s;
}
function number(value, min = 0, max = 1e9, integer = false) {
  if (value == null || value === '') return '';
  const n = Number(value);
  check(
    Number.isFinite(n) &&
      n >= min &&
      n <= max &&
      (integer ? Number.isInteger(n) : Math.abs(n * 100 - Math.round(n * 100)) < 1e-5),
    'Invalid amount or quantity',
  );
  return n;
}
function contact(b) {
  const lead = createResellerLead(b);
  const website = clean(b.website, 500),
    email = clean(b.email, 254).toLowerCase();
  check(
    lead.source.length <= 1000 &&
      (!website || (/^https:\/\/[^\s]+$/.test(website) && !new URL(website).username)),
    'Use HTTPS links',
  );
  check(!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Invalid email');
  return {
    ...lead,
    website,
    email,
    whatsapp: b.whatsapp ? normalizeResellerPhone(b.whatsapp) : '',
    notes: clean(b.notes, 3000),
    follow: date(b.follow),
  };
}
const phones = (c) => [
  ...new Set([c.email?.toLowerCase(), c.phone, c.whatsapp, ...(c.aliases || [])].filter(Boolean)),
];
function suppress(d, c, actor) {
  for (const h of d.history)
    if (h.lead === c.id)
      Object.assign(h, { name: 'Removed', message: '', notes: '', response: '', follow: '', status: 'Removed' });
  for (const pending of Object.values(d.emailReceipts || {}))
    if (pending.lead === c.id) delete pending.message;
  const removed = {
    id: c.id,
    status: 'Removed',
    consent: 'Opted out',
    aliases: phones(c),
    createdAt: c.createdAt,
    removedAt: new Date().toISOString(),
    actor,
  };
  d.leads[d.leads.indexOf(c)] = removed;
}
function unique(d, x, except) {
  check(
    !d.leads.some((c) => c !== except && phones(c).some((n) => phones(x).includes(n))),
    'Duplicate or suppressed phone or email',
  );
}
export function visibleReviews(d) {
  return (d.reviews || []).filter(x => {
    try { unique(d,x); return true } catch { return false }
  });
}
export function stageReviews(d, rows, limit=40) {
  d.reviews = visibleReviews(d);
  let added = 0;
  for (const row of rows) {
    if (added >= Math.min(40,limit)) break;
    try {
      const x = contact(row);
      unique(d,x);
      unique({leads:d.reviews},x);
      d.reviews.push({...x,id:id()});
      added++;
    } catch { /* Skip invalid, duplicate and suppressed results. */ }
  }
  return added;
}
export function addContacts(d, rows, actor, partial = false) {
  check(Array.isArray(rows) && rows.length > 0 && rows.length <= 200, 'Import 1–200 records');
  let added = 0;
  for (const b of rows) {
    try {
      const x = contact(b);
      unique(d, x);
      d.leads.push({ ...x, id: id(), consent: 'Unknown', actor });
      added++;
    } catch (e) {
      if (!partial) throw e;
    }
  }
  return added;
}
function offer(b) {
  const t = {
    title: clean(b.title, 120),
    body: clean(b.body, 4000),
    discount: number(b.discount, 5, 50),
    quantity: number(b.quantity, 1, 1e8, true),
    bonus: number(b.bonus, 1, 1e8, true),
    duration: clean(b.duration, 80),
    original: number(b.original),
    price: number(b.price),
    start: date(b.start),
    end: date(b.end),
    panels: clean(b.panels, 500),
  };
  for (const l of ['fr', 'ar', 'es']) t[l] = clean(b[l], 5000);
  check(
    t.title && t.body && (!t.end || !t.start || t.end >= t.start),
    'Title, message and valid date range required',
  );
  check(!t.bonus || t.quantity, 'Set buy quantity with bonus credits');
  if (t.original !== '' && t.price !== '') {
    check(t.price <= t.original, 'Price exceeds original');
    if (t.discount)
      check(
        Math.round(t.original * (100 - t.discount) + 1e-7) === Math.round(t.price * 100),
        'Price and discount differ',
      );
  }
  for (const msg of [t.body, t.fr, t.ar, t.es]) {
    for (const m of msg.matchAll(/(\d+(?:\.\d+)?)\s*%/g))
      check(+m[1] === t.discount, 'Message discount differs from configured offer');
  }
  return t;
}
function sentWhatsApp(d,c,t) {
  return d.history.some(h=>h.lead===c.id && h.offer===t.id &&
    (!h.channel || h.channel==='WhatsApp') && (!h.edition || h.edition===(t.edition || 'original')));
}
export function operate(d, user, b) {
  const { owner, actor, rights } = user;
  const allow = (p) => owner || rights.includes(p);
  const need = (p) => check(allow(p), 'Permission denied');
  need('view');
  const now = Date.now(),
    day = bangkok(now);
  const { action } = b;
  if (action === 'read') {
    const wa = new Set(d.history.filter(h=>!h.channel || h.channel==='WhatsApp')
      .map(h=>h.lead+':'+h.offer+':'+(h.edition || '*')));
    return {
      revision: d.revision,
      today: day,
      owner,
      rights,
      research: d.research,
      runs: d.runs,
      reviews: owner ? visibleReviews(d) : [],
      leads: d.leads.map(({ aliases, open, emailToken, ...c }) => ({
        ...c,
        sentWA:d.templates.filter(t=>wa.has(c.id+':'+t.id+':*') ||
          wa.has(c.id+':'+t.id+':'+(t.edition || 'original'))).map(t=>t.id),
        sentMail:d.templates.filter(t=>d.emailReceipts?.[c.id+':'+t.id+':'+(t.edition||'original')]?.sent).map(t=>t.id),
      })),
      templates: d.templates.filter(
        (t) => owner || (t.approved && t.enabled && (allow('prepare') || allow('contact') || allow('stats'))),
      ),
      history: d.history.map(({ amount, cost, ...h }) => (owner ? { ...h, amount, cost } : h)),
    };
  }
  if (action === 'export') {
    need('export');
    return {
      rows: d.leads.filter((c) => c.status !== 'Removed').map(({ aliases, open, emailToken, ...c }) => c),
    };
  }
  check(b.revision === d.revision, 'Data changed. Refresh and try again.');
  const c = d.leads.find((x) => x.id === b.id),
    t = d.templates.find((x) => x.id === b.template);
  const active = () => check(c && c.status !== 'Removed', 'Inactive or missing contact');
  const ownerOnly = () => check(owner, 'Owner approval required');
  let result = {};
  switch (action) {
    case 'verify':
    case 'dismiss': {
      ownerOnly();
      const x = visibleReviews(d).find(r => r.id === b.id);
      check(x, 'Result unavailable');
      if (action === 'verify') {
        const proof = clean(b.proof,500);
        check(proof.length >= 8, 'Record evidence of IPTV business activity');
        result.added = addContacts(d,[{...x,notes:x.notes.slice(0,2400)+'\nIPTV business verification: '+proof}],actor);
        result.lead = d.leads.at(-1).id;
      } else {
        d.leads.push(x);
        suppress(d,x,actor);
      }
      d.reviews = visibleReviews(d);
      break;
    }
    case 'add':
      need('add');
      result.added = addContacts(d, b.rows, actor);
      break;
    case 'edit': {
      need('edit');
      active();
      const x = contact({ ...c, ...b.fields });
      unique(d, x, c);
      if (x.email !== c.email) {
        check(!c.emailOut, 'Opted-out email cannot be replaced');
        Object.assign(c, { emailAt: null, emailBy: null, emailProof: null, emailToken: null });
      }
      const changed = x.phone !== c.phone || x.whatsapp !== c.whatsapp;
      Object.assign(c, { ...x, aliases: phones(c), status: c.status, createdAt: c.createdAt });
      if (changed) Object.assign(c, { consent: 'Unknown', proof: '', consentedAt: null, open: null });
      break;
    }
    case 'emailconsent':
      active();
      need('edit');
      check(
        c.email && !c.emailOut && b.confirm === true && clean(b.proof, 500),
        'Explicit email consent required',
      );
      Object.assign(c, {
        emailAt: now,
        emailBy: actor,
        emailProof: clean(b.proof, 500),
        emailToken: c.emailToken || id(),
      });
      break;
    case 'mailpreview':
    case 'mailsend': {
      active();
      need('prepare');
      check(c.email && c.emailAt && !c.emailOut && c.emailToken, 'No email opt-in');
      check(
        t && eligible(t, c, day) && Object.hasOwn(languages, b.lang),
        'Offer not active or panel ineligible',
      );
      const mail = creditMail(t, c, b.lang, action === 'mailsend' ? c.emailToken : 'preview');
      check(
        mail.subject && mail.message && !/\[[^\]]+\]/.test(mail.message),
        'Missing translation or variables',
      );
      if (action === 'mailpreview') return { subject: mail.subject, html: mail.html, to: c.email };
      need('contact');
      check(b.confirm === true, 'Confirm sending first');
      const key = c.id + ':' + t.id + ':' + (t.edition || 'original');
      d.emailReceipts ??= {};
      check(!d.emailReceipts[key], 'Already sent or awaiting delivery verification');
      const receipt = id();
      d.emailReceipts[key] = {
        receipt,
        message: mail.message,
        lead: c.id,
        template: t.title,
        offer: t.id,
        discount: t.discount,
        quantity: t.quantity,
        bonus: t.bonus,
        lang: b.lang,
        agent: actor,
        at: now,
      };
      result = { key, receipt, to: c.email, subject: mail.subject, html: mail.html };
      break;
    }
    case 'consent':
      need('edit');
      active();
      check(
        c.whatsapp && clean(b.proof, 500) && b.confirm === true,
        'Record explicit WhatsApp permission first',
      );
      Object.assign(c, {
        consent: 'Opted in',
        proof: clean(b.proof, 500),
        consentedAt: now,
        consentedBy: actor,
      });
      break;
    case 'remove':
    case 'optout':
      if (action === 'remove') need('remove');
      else check(allow('contact') || allow('edit'), 'Permission denied');
      active();
      suppress(d, c, actor);
      break;
    case 'response': {
      need('status');
      active();
      check(b.status !== 'Removed', 'Use remove');
      if (b.status === 'On trial' || c.status === 'On trial') need('trials');
      const response = clean(b.response, 1500);
      check(b.confirm === true && response, 'A confirmed response is required');
      const follow = date(b.follow);
      (c.responses ??= []).unshift({ at: now, actor, response, status: b.status, follow });
      Object.assign(c, changeResellerStatus(c, b.status), { response, follow });
      const h = d.history.find((x) => x.lead === c.id && (!b.history || x.id === b.history));
      if (h)
        Object.assign(h, {
          response,
          status: c.status,
          follow,
          notes: clean(b.notes ?? h.notes, 1500),
          respondedBy: actor,
        });
      break;
    }
    case 'template': {
      ownerOnly();
      const x = offer(b.fields);
      if (b.template) check(t, 'Template not found');
      const record = { ...x, customer:!!d.customerOffers, edition: id(), id: t?.id || id(), approved: false, enabled: false };
      if (t) d.templates[d.templates.indexOf(t)] = record;
      else d.templates.push(record);
      break;
    }
    case 'delete':
    case 'duplicate':
    case 'activate':
    case 'disable':
      ownerOnly();
      check(t, 'Unknown template');
      if (action === 'delete') d.templates.splice(d.templates.indexOf(t), 1);
      if (action === 'duplicate')
        d.templates.push({
          ...t,
          id: id(),
          title: t.title.slice(0, 110) + ' copy',
          approved: false,
          enabled: false,
          approvedAt: null,
        });
      if (action === 'disable') t.enabled = false;
      if (action === 'activate') {
        check(b.confirm === true && (!t.end || t.end >= day), 'Approve an unexpired offer');
        offer(t);
        for (const l of Object.keys(languages))
          if (l === 'en' || t[l])
            check(
              !/\[[^\]]+\]/.test(renderOffer(t, { name: 'X', panel: 'X', country: 'X', whatsapp: 'X' }, l)),
              'Fill all template variables before approval',
            );
        Object.assign(t, { approved: true, enabled: true, approvedAt: now, approvedBy: actor });
      }
      break;
    case 'preview':
    case 'open':
    case 'sent': {
      active();
      need('prepare');
      check(
        t && eligible(t, c, day) && Object.hasOwn(languages, b.lang),
        'Offer not active or panel ineligible',
      );
      check(c.consent === 'Opted in' && c.whatsapp, 'WhatsApp permission required');
      const message = renderOffer(t, c, b.lang);
      check(message && !/\[[^\]]+\]/.test(message), 'Missing translation or variables');
      if (action === 'preview') return { message };
      need('contact');
      check(!sentWhatsApp(d,c,t),'Already sent by WhatsApp');
      if (action === 'open') {
        c.open = { message, edition:t.edition, key: id(), actor, userId: user.userId, template: t.id, lang: b.lang, at: now };
        result = {
          key: c.open.key,
          url: 'https://wa.me/' + c.whatsapp.slice(1) + '?text=' + encodeURIComponent(message),
        };
      } else {
        check(
          b.confirm === true &&
            c.open?.key === b.key &&
            c.open.message === message &&
            c.open.edition === t.edition &&
            c.open.actor === actor &&
            c.open.userId === user.userId &&
            c.open.template === t.id &&
            c.open.lang === b.lang &&
            now - c.open.at < 3600000,
          'Open WhatsApp first and confirm the manual send',
        );
        delete c.open;
        c.last = now;
        c.follow = date(b.follow);
        d.history.unshift({
          id: id(),
          lead: c.id,
          name: c.name,
          country: c.country,
          panel: c.panel,
          template: t.title,
          offer: t.id,
          message,
          channel: 'WhatsApp',
          edition: t.edition || 'original',
          discount: t.discount,
          quantity: t.quantity,
          bonus: t.bonus,
          lang: b.lang,
          at: now,
          agent: actor,
          status: 'Pending',
          follow: c.follow,
          notes: clean(b.notes, 1500),
        });
      }
      break;
    }
    case 'purchase': {
      ownerOnly();
      const h = d.history.find((x) => x.id === b.history);
      const amount = number(b.amount, 0.01),
        cost = number(b.cost);
      check(
        h && !h.purchased && amount && cost !== '' && b.confirm === true,
        'Confirm a new purchase and its cost',
      );
      Object.assign(h, { amount, cost, purchased: now, confirmedBy: actor });
      break;
    }
    case 'schedule':
      ownerOnly();
      d.research = b.enabled === true;
      break;
    default:
      throw Error('Unknown operation');
  }
  if (c && c.status !== 'Removed' && d.leads.includes(c)) {
    c.updatedAt = new Date(now).toISOString();
    c.updatedBy = actor;
  }
  d.revision++;
  return { ...result, revision: d.revision };
}

export function finishEmail(d, key, receipt, accepted) {
  const record = d.emailReceipts?.[key];
  if (!record || record.receipt !== receipt || record.sent) return;
  if (!accepted) delete d.emailReceipts[key];
  else {
    const c = d.leads.find((x) => x.id === record.lead);
    const active = c && c.status !== 'Removed';
    const now = Date.now();
    if (active) c.last = now;
    d.history.unshift({
      ...record,
      message: active ? record.message : '',
      id: receipt,
      at: now,
      name: active ? c.name : 'Removed',
      country: active ? c.country : '',
      panel: active ? c.panel : '',
      status: active ? 'Pending' : 'Removed',
      channel: 'Email',
      follow: active ? c.follow : '',
      notes: '',
    });
    d.emailReceipts[key] = { receipt, sent: now };
  }
  d.revision++;
}

export function unsubscribeCredit(d, token) {
  const c = d.leads.find((x) => token && x.emailToken === token);
  if (!c || c.emailOut) return false;
  c.emailOut = Date.now();
  delete c.emailAt;
  d.revision++;
  return true;
}

// Install once per directory. Deleted or edited drafts stay that way.
export function installPanelOffers(d, packages, currency) {
  if (d.panelOffersV1) {
    // Only upgrade the original package offer. Leave user-authored terms intact.
    for (const t of d.templates) {
      if(t.title!=='Credit package & subscription panel · 10% off' || t.discount!==10 ||
        !t.body.startsWith('Save [Discount]% on [Credit Quantity] reseller credits') ||
        [t.fr,t.es,t.ar].some(text=>/10\s*%/.test(text||''))) continue;
      Object.assign(t,{title:'Credit package & subscription panel · 20% off',discount:20,
        price:t.original>0 ? Math.round(t.original*80+1e-7)/100 : '',
        approved:false,enabled:false,approvedAt:null,approvedBy:null,edition:id()});
      d.revision++;
    }
    return;
  }
  const drafts = [offer({
    title: 'Wholesale quote & subscription management',
    body: `Wholesale credits for your next renewals

Hello [Reseller Name],

How many IPTV credits do you use each month? We can quote a wholesale package based on your volume.

With the INTPROTO-TV reseller panel, you can track subscriptions, check expiry dates and plan renewals in one place.

Reply with your monthly credit volume and panel name. We’ll send you a package price and explain how to manage your subscriptions.

[Website]`,
  })];
  const options = (Array.isArray(packages) && currency === 'USD' ? packages : [])
    .filter(p => Number.isInteger(+p?.credits) && +p.credits > 0 && +p.credits <= 1e8 &&
      +p.price >= 1 && +p.price <= 1e9 && Math.abs(p.price*100-Math.round(p.price*100)) < 1e-5);
  const pack = options.find(p => +p.credits === 20) || options[0];
  drafts.push(offer({
    title: 'Credit package & subscription panel · 20% off',
    quantity: pack?.credits, original: pack?.price, discount: 20,
    price: pack ? Math.round(pack.price * 80 + 1e-7) / 100 : '',
    body: `Save [Discount]% on [Credit Quantity] reseller credits

Hello [Reseller Name],

Planning your next round of renewals? Get [Credit Quantity] INTPROTO-TV credits for USD [Promotional Price] instead of USD [Original Price].

Use your reseller panel to see which subscriptions expire soon and plan your renewals.

Reply with CREDITS and your panel name. Our support team will confirm eligibility and the discounted total before you pay.

[Website]`,
  }));
  d.templates.unshift(...drafts.map(t=>({...t,id:id(),edition:id(),approved:false,enabled:false})));
  d.panelOffersV1 = true;
  d.revision++;
}

// This directory is separate from the public-business research queue.
export function customerOffers(d) {
  if (d.customerOffers) return;
  d.customerOffers = true;
  d.research = false;
  d.templates = [20,30].map(discount=>({
    id:'subscription'+discount,customer:true,title:discount+'% off · IPTV subscription',
    discount,approved:false,enabled:false,
    body:`Save [Discount]% on an eligible IPTV subscription

Hello [Customer Name],

Thanks for your interest in INTPROTO-TV. Ask us about [Discount]% off a qualifying subscription. Tell us which device you use and how many months you need. Our support team will confirm your price and eligibility before you pay.

Reply STOP to opt out of offers.`
  }));
  d.revision++;
}
export function captureInterest(d,input) {
  if(input.emailOffers!==true && input.whatsappOffers!==true) return false;
  const actor=input.platform?'Offer signup · '+input.platform:'Free trial form';
  const added=addContacts(d,[{name:input.name,phone:input.phone,email:input.email,country:input.country,
    whatsapp:input.whatsappOffers===true?'+'+input.whatsapp.replace(/[^0-9]/g,''):'',source:input.platform?'https://intproto-tv.store/offers?src='+input.platform:'https://intproto-tv.store/freetrial',
    notes:'Requested IPTV subscription offers · '+actor}],actor,true);
  if(!added) return false;
  const c=d.leads.at(-1);
  if(input.platform)Object.assign(c,{platform:input.platform,interest:input.interest});
  for(const [enabled,action,channel] of [[input.emailOffers,'emailconsent','Email'],[input.whatsappOffers,'consent','WhatsApp']]){
    if(enabled===true) operate(d,{owner:true,actor},{action,id:c.id,revision:d.revision,
      confirm:true,proof:channel+' subscription offers selected · '+actor});
  }
  return true;
}

export function filterProspects(d,rows){
  const key=v=>v.includes('@')?v.toLowerCase():v.replace(/\D/g,'');
  const keys=x=>[...phones(x),x.email2].filter(Boolean).map(key).filter(Boolean);
  const seen=new Set(d.leads.flatMap(keys));
  for(const row of rows) if(row.blocked) for(const k of keys(row))seen.add(k);
  const results=[];
  for(const {blocked,...row} of rows){
    const ids=keys(row);
    if(blocked || !ids.length || ids.some(k=>seen.has(k)))continue;
    ids.forEach(k=>seen.add(k));
    results.push(row);
  }
  const priority=['Trial inquiry','Trial','Expired','Active','Other'];
  return results.sort((a,b)=>priority.indexOf(a.status)-priority.indexOf(b.status));
}
