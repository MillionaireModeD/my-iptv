import {
  bangkok,
  creditMail,
  eligible,
  languages,
  renderOffer,
  resellerStatuses,
  variables,
} from './promotion-resellers.js?v=158';

const sections = [
  'Overview',
  'Daily New Resellers',
  'All Resellers',
  'Accepted Resellers',
  'Refused Resellers',
  'On Trial',
  'Removed Contacts',
  'Credit Promotion Templates',
  'Promotion History',
  'Statistics',
  'Settings',
];
const labels = {
  name: 'Business name',
  phone: 'International phone (+…)',
  whatsapp: 'Public WhatsApp (+…)',
  country: 'Country',
  panel: 'Verified panel',
  source: 'Source URL (HTTPS)',
  email: 'Email',
  website: 'Website (HTTPS)',
  notes: 'Notes',
  follow: 'Next follow-up',
};
const terms = {
  title: 'Template name',
  discount: 'Discount % (5–50)',
  quantity: 'Buy / credit quantity',
  bonus: 'Get / bonus credits',
  duration: 'Trial duration',
  original: 'Original price (USD)',
  price: 'Promotional price (USD)',
  start: 'Starts',
  end: 'Expires',
  panels: 'Eligible panels, comma separated (blank for all)',
};
const langOptions = Object.entries(languages);
const data = (form) => Object.fromEntries(new FormData(form));
const fmt = (at) =>
  at
    ? new Date(at).toLocaleString('en-GB', {
        timeZone: 'Asia/Bangkok',
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : '—';
const pct = (n, total) => (total ? Math.round((n * 1000) / total) / 10 + '%' : '—');
export function periodStart(day, range) {
  const date = new Date(day + 'T00:00Z');
  if (range === 'Daily') return day;
  if (range === 'Weekly') {
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
    return date.toISOString().slice(0, 10);
  }
  if (range === 'Monthly') return day.slice(0, 7) + '-01';
  if (range === 'Yearly') return day.slice(0, 4) + '-01-01';
  return '';
}
export function metrics(d, period) {
  const start = periodStart(d.today, period);
  const leads = d.leads.filter((c) => bangkok(Date.parse(c.createdAt)) >= start);
  const active = leads.filter((c) => c.status !== 'Removed');
  const sends = d.history.filter((h) => bangkok(h.at) >= start);
  const sales = d.history.filter((h) => h.purchased && bangkok(h.purchased) >= start);
  const count = (s) => leads.filter((c) => c.status === s).length;
  const money = (n) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  return {
    leads,
    active,
    sends,
    values: {
      'New today': leads.filter((c) => bangkok(Date.parse(c.createdAt)) === d.today).length,
      'Active contacts': active.length,
      Pending: count('Pending'),
      Accepted: count('Accepted'),
      Refused: count('Refused'),
      'On trial': count('On trial'),
      Removed: count('Removed'),
      'Promotions sent': sends.length,
      'Confirmed purchases': sales.length,
      'Conversion rate': pct(sends.filter((h) => h.purchased).length, sends.length),
      'Acceptance rate': pct(count('Accepted'), active.length),
      ...(d.owner
        ? {
            Revenue: money(sales.reduce((n, h) => n + h.amount, 0)),
            Profit: money(sales.reduce((n, h) => n + h.amount - h.cost, 0)),
          }
        : {}),
    },
  };
}
export function csv(rows,columns) {
  const keys = columns || ['id', ...Object.keys(labels), 'status', 'consent', 'createdAt', 'last', 'response'];
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^\s*[=+@-]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  return (
    '\uFEFF' +
    [keys, ...rows.map((c) => keys.map((k) => c[k]))].map((r) => r.map(cell).join(',')).join('\r\n')
  );
}
export function inquiryFields(text) {
  const emails = new Set(text.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)||[]);
  const phones = new Set((text.match(/\+[1-9](?:[ ().-]*\d){7,14}(?!\d)/g)||[]).map(v=>v.replace(/[^+\d]/g,'')));
  if(emails.size>1 || phones.size>1) throw Error('Use a single customer inquiry with one international number and at most one email.');
  return {phone:[...phones][0]||'',email:[...emails][0]||''};
}
export async function openDirectory(root, { customer=false, organic=false, api, modal, closeModal, toast, field, esc, download }) {
  const url = customer ? '/api/admin/customer-promotions' : '/api/admin/promotion-resellers';
  const tabs=customer ? sections.map(s=>s.replaceAll('Resellers','Customers').replace('Credit Promotion','Subscription Offer')) : sections;
  if(customer) {tabs[10]='Existing customers';tabs[11]='Organic leads';}
  let page=0;
  let d,
    tab = customer && organic?11:0,
    filter = {},
    period = 'All time';
  const can = (k) => d.owner || d.rights.includes(k);
  const post = (action, p = {}) => api('POST', url, { action, revision: d.revision, ...p });
  const btn = (action, text, key = '', primary = false) =>
    `<button type="button" class="btn sm ${primary ? 'primary' : ''}" data-pr="${action}" data-key="${esc(key)}">${esc(text)}</button>`;
  const select = (title, key, v, options) => field(title, key, v, { type: 'select', options });
  const area = (name, key, v = '', rows = 3) => field(name, key, v, { type: 'textarea', rows });
  const fields = (map, item) =>
    Object.entries(map)
      .map(([k, label]) =>
        k === 'notes'
          ? area(label, k, item[k])
          : field(label, k, item[k] ?? '', {
              type: ['start', 'end', 'follow'].includes(k) ? 'date' : 'text',
            }),
      )
      .join('');
  const row = (html) => `<div class="row" style="gap:8px;flex-wrap:wrap;margin:10px 0">${html}</div>`;
  const card = (title, html) =>
    `<section class="card" style="min-width:0;overflow-wrap:anywhere"><h3>${esc(title)}</h3>${html}</section>`;
  const grid = (html) =>
    `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:12px">${html}</div>`;
  const empty = '<p class="muted">No matching records.</p>';
  const show = (title, html) => {
    const el = modal(title, '<form style="min-width:0;overflow-wrap:anywhere">' + html + '</form>', {
      wide: true,
    });
    el.querySelector('form').onsubmit = (e) => e.preventDefault();
    el.onclick = handle;
    return el;
  };
  async function refresh() {
    d = await api('GET', url);
    draw();
  }
  async function save(action, b) {
    const r = await post(action, b);
    closeModal();
    await refresh();
    toast(
      r.run?.status || (r.skipped ? 'Already run today or paused' : r.added ? r.added + ' added' : 'Saved'),
    );
  }
  function chart(title, items, key, conversion = false) {
    const groups = new Map();
    for (const item of items) {
      const k = key(item) || 'Unspecified';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(item);
    }
    const list = [...groups].map(([k, v]) => [
      k,
      conversion ? Math.round((100 * v.filter((h) => h.purchased).length) / v.length) : v.length,
    ]);
    if (title.endsWith(' growth')) list.sort().reverse();
    else list.sort((a, b) => b[1] - a[1]);
    const max = conversion ? 100 : Math.max(1, ...list.map((x) => x[1]));
    return card(
      title,
      list
        .slice(0, 12)
        .map(
          ([k, n]) =>
            `<div style="margin:10px 0"><b style="float:right">${n}${conversion ? '%' : ''}</b>${esc(k)}<div class="wp-bar"><i style="width:${(100 * n) / max}%"></i></div></div>`,
        )
        .join('') || empty,
    );
  }
  function report() {
    const { values, leads, active, sends } = metrics(d, tab === 0 ? 'All time' : period);
    return (
      (tab === 9
        ? row(
            ['Daily', 'Weekly', 'Monthly', 'Yearly', 'All time']
              .map((p) => btn('period', p, p, p === period))
              .join(''),
          )
        : '') +
      '<div class="stats">' +
      Object.entries(values)
        .map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`)
        .join('') +
      '</div>' +
      (tab === 9
        ? '<p class="small muted">Bangkok dates. Status and acceptance use contacts added in the period. Conversion uses confirmed purchases per promotion sent. Sales totals use purchase confirmation dates.</p>' +
          grid(
            chart(customer?'Customer growth':'Reseller growth', leads, (x) => bangkok(Date.parse(x.createdAt))) +
              chart('Promotion performance', sends, (x) => x.template) +
              chart('Countries', active, (x) => x.country) +
              chart('IPTV panels', active, (x) => x.panel) +
              chart('Conversion rates', sends, (x) => x.template, true),
          )
        : '')
    );
  }
  function controls(history = false) {
    const keys = history
      ? { name: 'Reseller or ID', agent: 'Agent', country: 'Country', template: 'Promotion' }
      : { name: 'Name, email, number or ID', country: 'Country', panel: 'Panel' };
    return `<form data-filter class="card"><div class="grid3">${fields(keys, filter)}${field(history ? 'Contact date' : 'Date added', 'date', filter.date || '', { type: 'date' })}${select('Status', 'status', filter.status, [['', 'Any status'], ...resellerStatuses.map((s) => [s, s])])}</div>${row(btn('filter', 'Apply filters', '', 'primary') + btn('reset', 'Reset'))}</form>`;
  }
  function match(c) {
    return Object.entries(filter).every(
      ([k, v]) =>
        !v ||
        (k === 'date'
          ? bangkok(c.at || Date.parse(c.createdAt)) === v
          : k === 'status'
            ? v === c.status
            : String(k === 'name' ? [c.name, c.id, c.lead, c.email, c.phone, c.whatsapp].join(' ') : c[k] || '')
                .toLowerCase()
                .includes(v.trim().toLowerCase())),
    );
  }
  function entries() {
    const status = ['', '', '', 'Accepted', 'Refused', 'On trial', 'Removed'][tab];
    const all = d.leads
      .filter(
        (c) =>
          (status ? c.status === status : c.status !== 'Removed') &&
          (tab !== 11 || d.organicIds?.includes(c.id)) &&
          (tab !== 1 || bangkok(Date.parse(c.createdAt)) === d.today) &&
          match(c),
      )
      .reverse();
    return (
      (tab===0 || tab===2 ? '' : controls()) +
      `<p class="small muted">${all.length} records</p>` +
      grid(
        all
          .map((c) => {
            if (c.status === 'Removed') return card('Suppressed', esc(c.id) + ' · ' + fmt(c.removedAt));
            return card(
              c.name,
              `<span class="pill">${esc(c.status)}</span> · WhatsApp ${esc(c.consent)}<p class="small muted">${esc(c.id)}<br>Added ${fmt(c.createdAt)} · ${esc(c.country)} · ${esc(c.panel)}</p>
   ${customer && c.actor?.startsWith('Offer signup · ') ? '<p>'+esc(c.actor)+' · '+esc(c.interest||'Subscription offers')+'</p>' : ''}
   <b>${esc(c.phone)}</b><br>WhatsApp ${esc(c.whatsapp || '—')}<br>${c.email ? 'Email · ' + esc(c.email) + ' · ' + (c.emailOut ? 'Opted out' : c.emailAt ? 'Opted in' : 'Consent needed') : ''}
   <p><a href="${esc(c.source)}" target="_blank" rel="noopener noreferrer">Source</a> · ${esc(c.website)}</p>
   <p>${esc(c.notes)}<br>${esc(c.response || '')}</p>${c.responses?.length ? '<details><summary>Response history</summary>' + c.responses.map((r) => '<p>' + fmt(r.at) + ' · ' + esc(r.actor) + ' · ' + esc(r.status) + '<br>' + esc(r.response) + '</p>').join('') + '</details>' : ''}<div class="small">Last contact ${fmt(c.last)}<br>Follow-up ${esc(c.follow || '—')}</div>` +
                row(
                  (can('edit')
                    ? btn('edit', 'Edit', c.id) + (c.whatsapp ? btn('consent', 'Consent', c.id) : '')
                    : '') +
                    (c.email && !c.emailOut && can('edit')
                      ? btn('emailconsent', 'Email consent', c.id)
                      : '') +
                    channelButtons(c) +
                    (can('status') ? btn('response', 'Response / status', c.id) : '') +

                    (can('contact') || can('edit') ? btn('optout', 'Opt out', c.id) : '') +
                    (can('remove') ? btn('remove', 'Remove', c.id) : ''),
                ),
            );
          })
          .join('') || empty,
      )
    );
  }
  function history() {
    return (
      controls(true) +
      grid(
        d.history
          .filter(match)
          .map((h) =>
            card(
              h.name + ' · ' + h.template,
              (h.status==='Removed' ? '' : previous(h)) +
              `<div class="small muted">${esc(h.lead)}<br>${fmt(h.at)} · ${esc(h.channel || 'WhatsApp')} · ${esc(h.agent)} · ${esc(h.country)}</div>
   <p>${esc(h.status)} · ${h.discount ? esc(h.discount) + '% off' : 'Custom terms'}${customer?'':' · '+esc(h.quantity || '—')+' credits · '+esc(h.bonus || 0)+' bonus'}</p>
   ${esc(h.response || '')}<br>${esc(h.notes || '')}<p>Follow-up ${esc(h.follow || '—')}</p>` +
                row(
                  (can('status') && h.status !== 'Removed' ? btn('reply', 'Record response', h.id) : '') +
                    (h.purchased
                      ? 'Purchased' + (d.owner ? ' · $' + esc(h.amount) + ' · cost $' + esc(h.cost) : '')
                      : d.owner
                        ? btn('purchase', 'Confirm purchase', h.id)
                        : ''),
                ),
            ),
          )
          .join('') || empty,
      )
    );
  }
  function templates() {
    return (
      (d.owner ? row(btn('new', 'New template', '', true)) : '') +
      grid(
        d.templates
          .map((t) =>
            card(
              t.title,
              `<span class="pill">${t.enabled ? 'Enabled' : t.approved ? 'Disabled' : 'Draft · approval required'}</span><p>${esc(t.start || 'Any date')} – ${esc(t.end || 'No expiry')} · ${esc(t.panels || 'All panels')}</p><p>${esc(t.body.slice(0, 140))}…</p>` +
                row(
                  btn('inspect', 'Preview', t.id) +
                    btn('samplemail', 'HTML email', t.id) +
                    (d.owner
                      ? btn('template', 'Edit', t.id) +
                        btn('duplicate', 'Duplicate', t.id) +
                        btn(
                          t.enabled ? 'disable' : 'activate',
                          t.enabled ? 'Disable' : 'Approve & enable',
                          t.id,
                          true,
                        ) +
                        btn('delete', 'Delete', t.id)
                      : ''),
                ),
            ),
          )
          .join('') || empty,
      )
    );
  }
  function available(c,email) {
    const sent = (email ? c.sentMail : c.sentWA) || [];
    return d.templates.filter(t=>eligible(t,c,d.today) && !sent.includes(t.id));
  }
  function previous(h) {
    const label = esc(h.channel || 'WhatsApp')+' · Sent · '+fmt(h.at)+' · '+esc(h.template);
    return '<details><summary>'+label+'</summary><div style="white-space:pre-wrap;overflow-wrap:anywhere">'+
      esc(h.message || 'Message text was not saved for this earlier send.')+'</div></details>';
  }
  function sentLog(c) {
    const items = d.history.filter(h=>h.lead===c.id && h.status!=='Removed');
    return items.length ? '<div style="flex-basis:100%">'+items.map(previous).join('')+'</div>' : '';
  }
  function channelButtons(c) {
    if (!can('prepare')) return '';
    return sentLog(c) + (c.whatsapp ? btn(available(c,false).length && c.consent === 'Opted in' ? 'prepare' : 'waoffer', 'WhatsApp', c.id, true) : '') +
      (c.email && !c.emailOut ? btn(available(c,true).length && c.emailAt ? 'mail' : 'emailoffer', (customer?'Email':'Credit email'), c.id, true) : '');
  }
  function previewChannel(contact, email, choice, lang) {
    const offers = d.templates;
    if (!offers.length) throw Error('No offers available. Ask the owner to add an offer template.');
    const t = offers.find(x=>x.id===choice) || offers.find(x=>eligible(x,contact,d.today)) || offers[0];
    const locale = lang && t[lang] && Object.hasOwn(languages,lang) ? lang : 'en';
    const mail = creditMail(t,contact,locale,'preview');
    const reviewing = d.reviews?.some(x=>x.id===contact.id);
    const consent = email ? contact.emailAt : contact.consent==='Opted in';
    const channel = email ? 'Email' : 'WhatsApp';
    const sent = (email ? contact.sentMail : contact.sentWA)?.includes(t.id);
    const proceed = (label) => btn('continueoffer',label,contact.id,true);
    const ready = !reviewing && consent && !sent && eligible(t,contact,d.today);
    const next = sent ? '<strong>✓ Sent · Choose another offer</strong>'
      : reviewing ? area('Evidence of this business’s IPTV services or products','proof','',2)+proceed('Verify & continue')
      : !consent ? (can('edit') ? area('When and how they agreed to '+channel+' promotions','proof','',2)+proceed('Confirm '+channel+' opt-in & continue') : 'Ask an editor to record consent.')
      : ready ? btn(email?'mailpreview':'preview','Review before sending',contact.id,true)
      : d.owner && !t.enabled ? proceed('Review offer for approval')
      : 'Check offer dates and eligible panels in Templates.';
    const panel=show(channel+' preview · '+esc(contact.name),
      '<p>'+esc(email?contact.email:contact.whatsapp)+'</p>'+
      select('Offer','template',t.id,offers.map(x=>[x.id,x.title+(x.enabled?'':' · inactive')]))+
      select('Language','lang',locale,langOptions.filter(([l])=>l==='en'||t[l]))+
      '<input type="hidden" name="channel" value="'+channel+'">'+
      (ready ? '' : '<p class="small muted">Sending requires verification, '+channel+' consent and an approved active offer.</p>')+
      row(next)+(email?'<iframe title="Credit email preview" sandbox="" style="border:0;width:100%;height:48vh"></iframe>':
      '<div style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(mail.message)+'</div>'));
    if(email) panel.querySelector('iframe').srcdoc=mail.html;
    panel.querySelector('form').onchange = e => {
      if(e.target.tagName!=='SELECT') return;
      const values=data(e.currentTarget);
      previewChannel(contact,email,values.template,values.lang);
    };
  }
  function readyList() {
    if (!can('contact') || !can('prepare')) return '';
    const rows = d.leads.filter(c=>c.status!=='Removed' && match(c) &&
      d.templates.some(t=>eligible(t,c,d.today))).map(c=>{
        const wa = c.whatsapp && c.consent==='Opted in' && available(c,false).length;
        const mail = c.email && c.emailAt && !c.emailOut && available(c,true).length;
        if (!wa && !mail) return '';
        return card(c.name,sentLog(c)+row((wa ? btn('prepare','WhatsApp · '+c.whatsapp,c.id,true) : '')+
          (mail ? btn('mail','Email · '+c.email,c.id,true) : '')));
      }).filter(Boolean);
    return card('Ready to send · '+rows.length,rows.length ? grid(rows.join('')) :
      '<p>Requires a verified contact, channel consent and an approved active offer.</p>');
  }
  function reviewList() {
    if (!d.owner) return '';
    const results = (d.reviews || []).filter(match);
    return card('Search results · '+results.length+' awaiting verification',
      '<p>Confirm the IPTV business connection before adding a contact. Record permission separately for each channel.</p>' +
      (grid(results.map(c=>card(c.name,
        '<div style="overflow-wrap:anywhere">'+esc(c.country)+'<br>WhatsApp · '+esc(c.whatsapp||'Unavailable')+
        '<br>Email · '+esc(c.email||'Unavailable')+'<p><a target="_blank" rel="noopener noreferrer" href="'+esc(c.source)+'">Check source</a></p>'+esc(c.notes)+'</div>'+
        row(channelButtons(c))+
        row(btn('verify','Verify & add',c.id,true)+btn('dismiss','Remove',c.id))
      )).join(''))));
  }
  function prospectMatch(x){
    const q=(filter.query||'').trim().toLowerCase();
    return (!filter.group || x.status===filter.group) &&
      [x.name,x.email,x.email2,x.phone,x.whatsapp,x.country].join(' ').toLowerCase().includes(q);
  }
  function prospects(){
    const rows=(d.prospects||[]).filter(prospectMatch);
    const count=Math.max(1,Math.ceil(rows.length/24));
    page=Math.max(0,Math.min(page,count-1));
    return card('Existing customers · '+rows.length,
      '<p>From Customers and pending trial requests. Already listed, duplicate and suppressed contacts are excluded. Review only. Marketing consent is not recorded.</p>'+
      '<form data-filter>'+field('Search name, email, phone or country','query',filter.query||'')+
      select('Account type','group',filter.group||'',[['','All types'],...['Trial inquiry','Trial','Expired','Active','Other'].map(k=>[k,k])])+
      row(btn('filter','Search','',true)+btn('reset','Reset')+btn('reviewexport','Export filtered CSV'))+'</form>'+
      row((page?btn('page','Previous',page-1):'')+'Page '+(page+1)+' of '+count+(page+1<count?btn('page','Next',page+1):''))+
      grid(rows.slice(page*24,page*24+24).map(x=>card(x.name||'Unnamed contact',
        '<span class="pill">'+esc(x.status)+'</span><p>'+esc(x.country||'')+'</p>'+
        'Email · '+esc([x.email,x.email2].filter(Boolean).join(' / ')||'—')+
        '<br>Phone · '+esc(x.phone||'—')+'<br>WhatsApp · '+esc(x.whatsapp||'—')+
        (x.expires?'<br>Expiry · '+esc(fmt(Date.parse(x.expires))):'')+
        row(btn('reviewcontact','Review contact',d.prospects.indexOf(x))))).join('')||empty));
  }
  function organicSummary(){
    const leads=d.leads.filter(c=>d.organicIds?.includes(c.id));
    const today=leads.filter(c=>bangkok(Date.parse(c.createdAt))===d.today).length;
    return card('Organic leads · '+leads.length,
      '<strong>'+today+' new today · daily goal 40</strong><p>Public offer signups only. Existing customer and trial matches are excluded. Source labels identify shared links, not verified traffic origin.</p>'+
      row((tab===11?'':btn('tab','View organic leads',11,true))+btn('shareoffers','Share signup page')+btn('copyoffers','Copy link','share'))+
      (leads.length?'':'<p>No new opt-ins yet. Share your signup page to start collecting requests.</p>'));
  }
  function research() {
    if(customer) return organicSummary()+card('Existing customers · '+(d.prospects||[]).length,
      '<p>Customer and trial records without recorded promotion consent.</p>'+btn('tab','View existing customers',10,true))+
      card('Collect customer requests',
      '<p>Share an offer link or use the <a href="/freetrial" target="_blank" rel="noopener">free trial form</a>. Refresh to see new opt-ins. The link identifies the source, not the visitor’s identity.</p>'+
      row(['facebook','instagram','google','tiktok','whatsapp','telegram'].map(p=>btn('copyoffers','Copy '+p+' link',p)).join(''))+
      '<a href="/offers" target="_blank" rel="noopener">Open signup page</a>');

    const r = d.runs[0];
    return card(
      'Daily research · 09:00 Bangkok',
      `<p>Public network research via PeeringDB or configured OpenAI web search · up to 40 new public IPTV business contacts per day · providers, installers, suppliers, software companies, resellers and related services · ${d.research ? 'Scheduled' : 'Paused'}</p><p>${r ? esc(r.day + ' · ' + (r.source || 'Research') + ' · ' + (r.checked == null ? '' : r.checked + ' sites checked · ') + r.status + ' · ' + (r.staged ?? r.added ?? 0) + (r.staged == null ? ' imported' : ' new results')) : 'No run recorded yet.'}</p>` +
        (d.owner
          ? row(btn('research', 'Run today’s search') + btn('schedule', d.research ? 'Pause' : 'Enable'))
          : '') +
        (tab === 10
          ? d.runs
              .slice(1)
              .map((x) => `<p>${esc(x.day)} · ${esc(x.status)} · ${x.added} added</p>`)
              .join('')
          : ''),
    );
  }
  function draw() {
    root.innerHTML =
      `<div class="card"><div class="small muted">${customer?"CUSTOMER PROMOTIONS":"RESELLER"} · v161 · ${d.today} · Asia/Bangkok</div>
   <h2>${tabs[tab]}</h2>${row(tabs.map((s, i) => ((i === 9 && !can('stats')) || (i === 7 && !can('prepare')) ? '' : btn('tab', s, i, i === tab))).join(''))}
   ${row((can('add') ? btn('add', 'Add contact', '', true) + btn('import', 'Manual import')+(customer?btn('inquiry','Extract from inquiry'):'') : '') + (can('export') && (!customer || tab!==10) ? btn('export', 'Export CSV') : '') + btn('refresh', 'Refresh'))}</div>` +
      (customer && tab===11 ? organicSummary()+entries() : customer && tab===10 ? prospects() : tab === 0
        ? (can('stats') ? report() : '') +
          research() + controls() + readyList() + reviewList() +
          card('All active contacts',entries()) +
          card(
            'Follow-ups due',
            d.leads
              .filter((c) => c.status !== 'Removed' && c.follow && c.follow <= d.today)
              .map((c) =>
                row(
                  esc(c.name) +
                    ' · ' +
                    esc(c.follow) +
                    (can('status') ? btn('response', 'Update', c.id) : ''),
                ),
              )
              .join('') || empty,
          )
        : tab <= 6
          ? (tab === 2 ? research()+controls()+readyList()+reviewList() : '') + entries()
          : tab === 7
            ? templates()
            : tab === 8
              ? history()
              : tab === 9
                ? report()
                : research() +
                  card(
                    'Access and consent',
                    'Assign Promotion Resellers permissions in Team. View is required. WhatsApp and email require separate consent. Sending requires Prepare and Contact. Only owners approve offers or confirm purchases. Opt-outs are suppressed permanently. All prices are USD. Translation uses Cloudflare Workers AI. Directory data from PeeringDB.',
                  ));
    root.querySelector('[data-filter]')?.addEventListener('submit', (e) => {
      e.preventDefault();
      filter = data(e.target);
      draw();
    });
  }

  function editor(t = {}) {
    show(
      (customer?'Subscription promotion':'Credit promotion'),
      `<div class="grid2">${fields(customer?Object.fromEntries(Object.entries(terms).filter(([k])=>!['quantity','bonus'].includes(k))):terms, t)}</div>
   <p class="small muted">Saving resets approval. Include the variables you need in your text.</p>
   <p class="small">${Object.keys(variables({}, {}))
     .map((k) => '[' + k + ']')
     .join(' · ')}</p>` +
        langOptions
          .map(
            ([l, n]) =>
              area(n, l === 'en' ? 'body' : l, t[l === 'en' ? 'body' : l] || '', 6) +
              btn('translate', 'Translate to ' + n, l),
          )
          .join('') +
        row(btn('draft', 'Preview') + btn('saveTemplate', 'Save draft', t.id || '', true)),
    );
  }
  const sample = {
    name: customer?'[Customer Name]':'[Reseller Name]',
    country: '[Country]',
    panel: '[Panel Name]',
    whatsapp: '[WhatsApp Number]',
  };
  function response(c, h) {
    show(
      'Confirmed response',
      select(
        'Status',
        'status',
        c.status,
        resellerStatuses
          .filter((s) => s !== 'Removed' && (s !== 'On trial' || can('trials')))
          .map((s) => [s, s]),
      ) +
        area('Reseller’s response', 'response') +
        field('Next follow-up', 'follow', c.follow || '', { type: 'date' }) +
        area('Contact history notes', 'notes', h?.notes || '') +
        btn('saveResponse', 'Confirm response', c.id, true) +
        `<input type="hidden" name="history" value="${esc(h?.id || '')}">`,
    );
  }
  async function handle(e) {
    const el = e.target.closest('[data-pr]');
    if (!el || el.disabled) return;
    e.preventDefault();
    e.stopPropagation();
    const { pr: a, key: k } = el.dataset;
    const form = el.closest('form'),
      v = form ? data(form) : {};
    const c = d.leads.find((x) => x.id === k),
      t = d.templates.find((x) => x.id === k),
      h = d.history.find((x) => x.id === k);
    el.disabled = true;
    try {
      switch (a) {
        case 'continueoffer': {
          const email=v.channel==='Email';
          let lead=k;
          if(!c) {
            if(!v.proof?.trim() || v.proof.trim().length<8) throw Error('Enter at least 8 characters of verification evidence.');
            const result=await post('verify',{id:k,proof:v.proof});
            lead=result.lead;
          } else if(email ? !c.emailAt : c.consent!=='Opted in') {
            if(!v.proof?.trim()) throw Error('Record when and how this contact opted in before continuing.');
            await post(email?'emailconsent':'consent',{id:k,proof:v.proof,confirm:true});
          } else {
            const offer=d.templates.find(x=>x.id===v.template);
            if(!offer || offer.enabled || !d.owner) throw Error('Check offer eligibility.');
            const termsText=Object.entries(terms).map(([key,label])=>label+' · '+(offer[key] || '—')).join('\n');
            const versions=langOptions.filter(([l])=>l==='en'||offer[l]).map(([l])=>renderOffer(offer,c,l));
            if(!confirm('Approve and enable this offer for all eligible contacts?\n'+termsText+'\n\n'+versions.join('\n\n'))) return;
            await post('activate',{template:v.template,confirm:true});
          }
          await refresh();
          const target=d.leads.find(x=>x.id===lead && x.status!=='Removed');
          if(!target) throw Error('Contact unavailable. Refresh the directory.');
          return previewChannel(target,email,v.template,v.lang);
        }
        case 'waoffer':
        case 'emailoffer':
          return previewChannel(c || d.reviews.find(x=>x.id===k),a==='emailoffer');
        case 'page':
          page=Number(k);return draw();
        case 'reviewexport':
          return download('customer-review-'+d.today+'.csv',csv((await post('reviewexport')).rows.filter(prospectMatch),
            ['name','email','email2','phone','whatsapp','country','status','expires','source','consent']),'text/csv;charset=utf-8');
        case 'reviewcontact': {
          const x=d.prospects[Number(k)];
          return show('Review customer','<p>Saving creates a Pending contact. Record permission separately for each channel before sending.</p>'+
            fields({...labels,name:'Customer name',whatsapp:'WhatsApp (+…)'},{...x,phone:x.phone||x.whatsapp,notes:'Customer record · '+x.status})+
            btn('saveContact','Add as pending','',true));
        }
        case 'tab':
          page=0;
          tab = +k;
          filter = {};
          return draw();
        case 'period':
          period = k;
          return draw();
        case 'refresh':
          return await refresh();
        case 'filter':
          page=0;
          filter = v;
          return draw();
        case 'reset':
          page=0;
          filter = {};
          return draw();
        case 'shareoffers': {
          const link='https://intproto-tv.store/offers?src=share';
          if(navigator.share) {
            try { await navigator.share({title:'INTPROTO-TV',text:'Request IPTV subscription offers by email or WhatsApp.',url:link});return; }
            catch(e){if(e.name==='AbortError')return;}
          }
          return show('Share signup page',field('Copy this link','link',link));
        }
        case 'export':
          if(customer && tab===11){
            const rows=(await post('organicexport')).rows.filter(match).map(x=>({...x,emailConsent:x.emailAt&&!x.emailOut?'Opted in':'No',platform:x.platform||x.actor}));
            return download('organic-leads-'+d.today+'.csv',csv(rows,['name','country','interest','platform','phone','whatsapp','email','emailConsent','consent','createdAt']),'text/csv;charset=utf-8');
          }
          return download(
            (customer?'customer-promotions-':'promotion-resellers-') + d.today + '.csv',
            csv((await post('export')).rows.filter(match)),
            'text/csv;charset=utf-8',
          );
        case 'copyoffers': {
          const link='https://intproto-tv.store/offers?src='+k;
          try{await navigator.clipboard.writeText(link);toast('Link copied');}
          catch{show('Copy signup link',field('Signup link','link',link));}
          return;
        }
        case 'inquiry':
          return show('Customer inquiry',area('Paste a message sent directly to your business. Only the email and phone will be extracted.','text')+btn('extract','Review details','',true));
        case 'extract':
        case 'add':
        case 'edit':
          return show(
            c ? 'Edit contact' : (customer?'New customer':'New reseller'),
            '<div class="grid2">' +
              fields(customer?{...labels,name:'Customer name',whatsapp:'WhatsApp (+…)'}:labels, c || (a==='extract'?inquiryFields(v.text):{})) +
              '</div>' +
              btn('saveContact', 'Save contact', k, true),
          );
        case 'saveContact':
          return await (k ? save('edit', { id: k, fields: v }) : save('add', { rows: [v] }));
        case 'import':
          return show(
            customer?'Import customer inquiries':'Import business contacts',
            '<p>Paste tab-separated rows from a spreadsheet in this order. No header. Up to 200 rows. Name, international phone and HTTPS source required. All start Pending.</p>' +
              area(
                'Name · Phone · Source · Country · WhatsApp · Email · Website · Panel · Notes',
                'rows',
                '',
                8,
              ) +
              btn('importRows', 'Import as pending', '', true),
          );
        case 'importRows':
          return await save('add', {
            rows: v.rows
              .trim()
              .split(/\r?\n/)
              .map((line) =>
                Object.fromEntries(
                  line
                    .split('\t')
                    .map((s, i) => [
                      [
                        'name',
                        'phone',
                        'source',
                        'country',
                        'whatsapp',
                        'email',
                        'website',
                        'panel',
                        'notes',
                      ][i],
                      s,
                    ]),
                ),
              ),
          });
        case 'emailconsent':
          return show(
            'Email marketing consent',
            '<p>' +
              esc(c.email) +
              ' · ' +
              fmt(c.emailAt) +
              '</p>' +
              area(
                'When and how the contact agreed to promotional emails',
                'proof',
                c.emailProof || '',
              ) +
              btn('mailoptin', 'Confirm explicit email opt-in', k, true),
          );
        case 'mailoptin':
          return await save('emailconsent', { id: k, proof: v.proof, confirm: true });
        case 'mail': {
          const choices = available(c,true).map((x) => [x.id, x.title]);
          if (!choices.length)
            throw Error('No approved offer for this panel. Review the offer templates.');
          return show(
            (customer?'Email':'Credit email'),
            '<p>' +
              esc(c.name) +
              ' · ' +
              esc(c.email) +
              '</p>' +
              select('Offer', 'template', '', choices) +
              select('Language', 'lang', 'en', langOptions) +
              btn('mailpreview', 'Preview HTML email', k, true),
          );
        }
        case 'samplemail':
        case 'mailpreview': {
          const draft = a === 'samplemail';
          const mail = draft
            ? creditMail(t, sample, v.lang || 'en', 'preview')
            : await post('mailpreview', { id: k, template: v.template, lang: v.lang });
          const panel = show(
            (customer?'HTML subscription email':'HTML credit email'),
            '<p>' +
              esc(mail.to || 'Sample · no recipient') +
              '</p><strong>' +
              esc(mail.subject) +
              '</strong>' +
              '<iframe title="Credit email preview" sandbox="" style="border:0;width:100%;height:48vh;margin-top:12px"></iframe>' +
              (draft
                ? select(
                    'Language',
                    'lang',
                    v.lang || 'en',
                    langOptions.filter(([l]) => l === 'en' || t[l]),
                  ) + btn('samplemail', 'Update preview', k)
                : '<input type="hidden" name="template" value="' +
                  esc(v.template) +
                  '"><input type="hidden" name="lang" value="' +
                  esc(v.lang) +
                  '">' +
                  (can('contact') ? btn('mailsend', 'Send HTML email', k, true) : '')),
          );
          panel.querySelector('iframe').srcdoc = mail.html;
          break;
        }
        case 'mailsend':
          if (confirm('Send this promotion now to ' + c.email + '?')) {
            await post('mailsend', { id: k, template: v.template, lang: v.lang, confirm: true });
            closeModal();
            await refresh();
            toast('Email accepted for delivery');
          }
          break;
        case 'consent':
          return show(
            'WhatsApp consent',
            `<p>${esc(c.whatsapp)} · ${esc(c.consent)} · ${fmt(c.consentedAt)}</p>` +
              area('When and how permission was given', 'proof', c.proof || '') +
              btn('optin', 'Confirm explicit opt-in', k, true),
          );
        case 'optin':
          return await save('consent', { id: k, proof: v.proof, confirm: true });
        case 'response':
          return response(c);
        case 'reply':
          return response(
            d.leads.find((x) => x.id === h.lead),
            h,
          );
        case 'saveResponse':
          if (confirm('Record this confirmed response?'))
            await save('response', { ...v, id: k, confirm: true });
          break;
        case 'optout':
        case 'remove':
          if (confirm('Permanently suppress this contact and remove identifying details?'))
            await save(a, { id: k });
          break;
        case 'new':
        case 'template':
          return editor(t);
        case 'draft':
          return alert(renderOffer({...v,customer}, sample));
        case 'translate': {
          const target = k === 'en' ? 'body' : k;
          const text = k === 'en' ? v.fr || v.ar || v.es : v.body;
          if (!text) throw Error('Enter source text first. English uses the first available translation.');
          if (v[target] && !confirm('Replace existing ' + languages[k] + ' text?')) break;
          const translated = await post('translate', { text, lang: k });
          form.elements[target].value = translated.text;
          break;
        }
        case 'saveTemplate':
          return await save('template', { template: k, fields: v });
        case 'activate':
        case 'inspect': {
          const html = langOptions
            .filter(([l]) => l === 'en' || t[l])
            .map(([l, n]) => area(n, 'msg' + l, renderOffer(t, sample, l), 8) + btn('copy', 'Copy', l))
            .join('');
          const panel = show(
            'Review offer',
            '<p>' +
              Object.entries(terms)
                .map(([key, label]) => esc(label) + ' · ' + esc(String(t[key] ?? '')))
                .join('<br>') +
              '</p>' +
              html +
              (a === 'activate' ? row(btn('approve', 'Approve these terms & enable', k, true)) : ''),
          );
          panel.querySelectorAll('textarea').forEach((x) => (x.readOnly = true));
          break;
        }
        case 'copy':
          await navigator.clipboard.writeText(form.elements['msg' + k].value);
          toast('Copied');
          break;
        case 'approve':
          if (confirm('Confirm commercial availability and all language versions?'))
            await save('activate', { template: k, confirm: true });
          break;
        case 'delete':
        case 'disable':
        case 'duplicate':
          if (a !== 'delete' || confirm('Delete template? History will be retained.'))
            await save(a, { template: k });
          break;
        case 'prepare': {
          const choices = available(c,false).map((x) => [x.id, x.title]);
          if (!choices.length) throw Error('No approved, active offer for this panel.');
          return show(
            'WhatsApp · ' + esc(c.name),
            select('Offer', 'template', '', choices) +
              select('Language', 'lang', 'en', langOptions) +
              btn('preview', 'Preview message', k, true),
          );
        }
        case 'preview': {
          const { message } = await post('preview', { id: k, template:v.template, lang:v.lang });
          const html =
            area('Personalized message', 'msgwa', message, 10) +
            row(
              btn('copy', 'Copy', 'wa') + (can('contact') ? btn('open', 'Prepare WhatsApp', k, true) : ''),
            ) +
            `<input type="hidden" name="template" value="${esc(v.template)}"><input type="hidden" name="lang" value="${esc(v.lang)}"><div data-next></div>`;
          show('Review · ' + esc(c.name), html).querySelector('textarea').readOnly = true;
          break;
        }
        case 'open': {
          const r = await post('open', { id: k, template: v.template, lang: v.lang });
          d.revision = r.revision;
          const next = form.querySelector('[data-next]');
          next.innerHTML =
            `<p>Send manually in WhatsApp. Return here to confirm only after sending.</p>
      <a class="btn primary" target="_blank" rel="noopener noreferrer" href="${esc(r.url)}">Open WhatsApp</a>
      <input type="hidden" name="key" value="${esc(r.key)}">` +
            area('Notes', 'notes') +
            field('Next follow-up', 'follow', c.follow || '', { type: 'date' }) +
            '<div data-confirm></div>';
          next
            .querySelector('a')
            .addEventListener(
              'click',
              () =>
                (next.querySelector('[data-confirm]').innerHTML = btn(
                  'sent',
                  'I sent this message',
                  k,
                  true,
                )),
            );
          el.remove();
          next.scrollIntoView({ block: 'nearest' });
          break;
        }
        case 'sent':
          if (confirm('Confirm the message was sent manually?'))
            await save('sent', { ...v, id: k, confirm: true });
          break;
        case 'purchase':
          return show(
            'Confirmed sale',
            field('Amount paid (USD)', 'amount', '') +
              field('Credit cost (USD)', 'cost', '') +
              btn('record', 'Confirm purchase', k, true),
          );
        case 'record':
          if (confirm('Record this confirmed purchase?'))
            await save('purchase', { ...v, history: k, confirm: true });
          break;
        case 'schedule':
          return await save('schedule', { enabled: !d.research });
        case 'verify': {
          const proof=prompt('What IPTV service or product does this business offer? Record your evidence. This does not grant marketing consent.');
          if(proof) await save(a,{id:k,proof});
          return;
        }
        case 'dismiss':
          if(confirm('Remove this result and suppress future imports?')) await save(a,{id:k});
          return;
        case 'research':
          if (confirm('Run public research and show available results?')) {tab=2; filter={}; await save('research');}
          break;
      }
    } catch (err) {
      if(form && form.isConnected) {
        const warning=form.querySelector('[role="alert"]') || document.createElement('p');
        warning.setAttribute('role','alert');
        warning.textContent=err.message;
        el.before(warning);
        warning.scrollIntoView({block:'nearest'});
      }
      toast(err.message, true);
    } finally {
      el.disabled = false;
    }
  }
  root.addEventListener('click', handle);
  await refresh();
}
