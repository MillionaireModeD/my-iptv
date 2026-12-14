import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeResellerPhone,
  createResellerLead,
  changeResellerStatus,
} from '../public/promotion-resellers.js';
test('international phone normalization', () => {
  assert.equal(normalizeResellerPhone('+1 (202) 555-0100'), '+12025550100');
  assert.throws(() => normalizeResellerPhone('123'));
});
test('new leads always start pending and require source', () => {
  const lead = createResellerLead({
    phone: '+12025550100',
    name: 'Example business',
    source: 'https://example.com',
    status: 'Accepted',
  });
  assert.equal(lead.status, 'Pending');
  assert.throws(() =>
    createResellerLead({ phone: lead.phone, name: lead.name, source: 'http://example.com' }),
  );
});
test('status updates and suppression', () => {
  const lead = createResellerLead({
    phone: '+12025550100',
    name: 'Example business',
    source: 'https://example.com',
  });
  assert.equal(changeResellerStatus(lead, 'On trial').status, 'On trial');
  assert.throws(() => changeResellerStatus(lead, 'Unknown'));
  assert.throws(() => changeResellerStatus(changeResellerStatus(lead, 'Removed'), 'Pending'));
});

import {
  creditPromotions,
  personalizeCreditPromotion,
  creditPromotionHtml,
} from '../public/promotion-resellers.js';
test('five default offers are disabled and require approval', () => {
  assert.equal(creditPromotions.length, 5);
  assert.ok(creditPromotions.every((t) => !t.approved && !t.enabled));
});
test('personalization replaces known fields without inventing missing ones', () => {
  assert.equal(
    personalizeCreditPromotion({ body: 'Hello [Reseller Name] — [Price]' }, { 'Reseller Name': 'Example' }),
    'Hello Example — [Price]',
  );
});
test('HTML email escapes untrusted values and includes opt-out text', () => {
  const html = creditPromotionHtml(creditPromotions[0], {
    'Reseller Name': '<script>alert(1)</script>',
    Website: 'https://intproto-tv.store',
  });
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('opt out'));
});

import { operate } from '../worker/promotions.js';
import { initialPromotions, bangkok } from '../public/promotion-resellers.js';
import { metrics, csv } from '../public/promotion-directory.js';
import { discover, translate } from '../worker/research.js';
const owner = { owner: true, actor: 'Owner', rights: [] };
const agent = { owner: false, actor: 'Agent', rights: ['view', 'prepare', 'contact'] };
const business = {
  name: 'Example Company',
  phone: '+12025550101',
  country: 'Canada',
  whatsapp: '+12025550102',
  source: 'https://example.org',
};
function directory() {
  const d = initialPromotions();
  const run = (action, body = {}, user = owner) =>
    operate(d, user, { revision: d.revision, action, ...body });
  run('add', { rows: [business] });
  return { d, run, id: d.leads[0].id };
}
test('permission gates, stale edits, aliases, removal and permanent suppression', () => {
  const { run, d, id } = directory();
  assert.throws(() => run('add', { rows: [{ ...business, phone: business.whatsapp }] }));
  assert.throws(() => run('edit', { revision: 0, id, fields: { name: 'Old' } }));
  assert.throws(() => run('export', {}, agent));
  assert.throws(() => run('remove', { id }, agent));
  assert.throws(() => run('response', { id, status: 'Accepted' }));
  assert.throws(() =>
    run(
      'response',
      { id, status: 'On trial', response: 'yes', confirm: true },
      { ...agent, rights: ['view', 'status'] },
    ),
  );
  run('consent', { id, proof: 'Fixture', confirm: true });
  run('edit', { id, fields: { whatsapp: '+12025550104' } });
  assert.equal(d.leads[0].consent, 'Unknown');
  run('optout', { id }, agent);
  assert.equal(run('export').rows.length, 0);
  assert.ok(!JSON.stringify(run('read')).includes(business.phone));
  assert.throws(() => run('add', { rows: [business] }));
  assert.throws(() => run('consent', { id, proof: 'Fixture', confirm: true }));
});
test('approved offer, manual confirmation, history, owner revenue and redaction', () => {
  const { d, run, id } = directory();
  const b = { id, template: 'discount20', lang: 'en', confirm: true };
  assert.throws(() => run('activate', b, agent));
  assert.throws(() => run('activate', { ...b, template: 'bonus' }));
  run('activate', b);
  assert.throws(() => run('preview', b, agent));
  run('consent', { id, proof: 'Fixture', confirm: true });
  assert.match(run('preview', b, agent).message, /20% OFF/);
  const { key, url } = run('open', b, agent);
  assert.match(url, /wa.me\/12025550102/);
  assert.equal(d.history.length, 0);
  assert.throws(() => run('sent', { ...b, key, confirm: false }, agent));
  run('sent', { ...b, key }, agent);
  assert.throws(() => run('open', b, agent), /Already sent/);
  assert.deepEqual(run('read').leads[0].sentWA, ['discount20']);
  assert.match(d.history[0].message, /20% OFF/);
  assert.throws(() => run('sent', { ...b, key }, agent));
  run('response', { id, status: 'Accepted', confirm: true, response: 'Customer confirmed' });
  const sale = { history: d.history[0].id, amount: 120, cost: 50, confirm: true };
  assert.throws(() => run('purchase', sale, agent));
  run('purchase', sale);
  assert.throws(() => run('purchase', sale));
  assert.equal(run('read', {}, agent).history[0].amount, undefined);
  assert.equal(metrics(run('read'), 'Daily').values.Profit, '$70.00');
  assert.equal(metrics(run('read'), 'Monthly').values['Conversion rate'], '100%');
  run('template', { template: 'discount20', fields: { ...d.templates[0], discount: 25 } });
  assert.throws(() => run('preview', b));
  assert.throws(() => run('template', { fields: { title: 'x', body: 'offer', discount: 51 } }));
  assert.throws(() =>
    run('template', { fields: { title: 'x', body: 'offer', discount: 20, original: 100, price: 30 } }),
  );
  assert.match(csv([{ name: '=1+1' }]), /'=1/);
});
test('research only imports cited public numbers and rejects invented translations', async () => {
  const ai = { apiKey: 'sk-00000000000000000000000' };
  const page = '<p>Example Company in Canada. Licensed IPTV wholesale reseller. +1 202 555 0101</p>';
  const request = async (url) =>
    String(url).includes('api.openai.com')
      ? Response.json({
          output: [
            {
              action: { sources: [{ url: business.source }] },
              content: [
                {
                  text: JSON.stringify([
                    business,
                    { ...business, phone: '+12025550109' },
                    { ...business, source: 'https://example.net' },
                  ]),
                },
              ],
            },
          ],
        })
      : new Response(page, { headers: { 'content-type': 'text/html' } });
  const found = await discover(ai, '2026-12-13', request);
  assert.equal(found.length, 1);
  assert.equal(found[0].whatsapp, '');
  assert.equal(bangkok(Date.parse('2026-12-13T17:00Z')), '2026-12-14');
  await assert.rejects(
    translate(ai, { lang: 'fr', text: '[Discount]%' }, async () =>
      Response.json({ output: [{ content: [{ text: '90%' }] }] }),
    ),
  );
});

test('public network research checks the actual business website and localizes via Workers AI', async () => {
  const { directoryDiscovery, supportsSearch } = await import('../worker/research.js');
  assert.ok(!supportsSearch({ provider: 'openrouter', apiKey: 'https://example.com' }));
  const request = async (url) => {
    if (url.includes('peeringdb.com'))
      return Response.json({ data: [{ name: 'Example Company', website: business.source, notes: 'IPTV' }] });
    return new Response('Example Company in Canada. Licensed IPTV wholesale reseller. +1 202 555 0101', {
      headers: { 'content-type': 'text/html' },
    });
  };
  const ai = { run: async () => ({ response: JSON.stringify(business) }) };
  const result = await directoryDiscovery(ai, '2026-12-13', request);
  assert.equal(result.checked, 1);
  assert.equal(result.rows[0].phone, business.phone);
  assert.equal(
    (
      await translate({}, { lang: 'fr', text: 'Hello [Reseller Name]' }, request, {
        run: async () => ({ response: 'Bonjour [Reseller Name]' }),
      })
    ).text,
    'Bonjour [Reseller Name]',
  );
});

test('translation rejects untranslated Arabic and changed variables', async () => {
  const body = { text: 'Hello [Reseller Name] 20%', lang: 'ar' };
  for (const response of [body.text, 'مرحبا 20%', 'مرحبا [Reseller Name] 30%']) {
    await assert.rejects(translate({}, body, null, { run: async () => ({ response }) }));
  }
});

test('only validated HTTPS redirects on the operator domain are followed', async () => {
  const { verifyBusiness } = await import('../worker/research.js');
  const urls = new Set([business.source]);
  const fetcher = async (url, opts) => {
    assert.equal(opts.redirect, 'manual');
    if (url === 'https://example.org/') return Response.redirect('https://www.example.org/');
    return new Response('Example Company Canada licensed IPTV reseller +12025550101', {
      headers: { 'content-type': 'text/html' },
    });
  };
  assert.equal((await verifyBusiness(business, urls, fetcher)).website, 'https://www.example.org');
  assert.equal(
    await verifyBusiness(business, urls, async () => Response.redirect('https://other.example.org/')),
    undefined,
  );
});

test('operator page can supply an optional advertised email but not a guessed address', async () => {
  const { verifyBusiness } = await import('../worker/research.js');
  const get = (extra) =>
    verifyBusiness(
      { ...business, email: 'guess@example.org' },
      new Set([business.source]),
      async () =>
        new Response('Example Company in Canada, licensed IPTV wholesale reseller +12025550101 ' + extra, {
          headers: { 'content-type': 'text/html' },
        }),
    );
  assert.equal(
    (await get('<a href="mailto:Sales@example.org">Contact sales</a>')).email,
    'sales@example.org',
  );
  assert.equal((await get('')).email, '');
  assert.equal((await get('sales@example.org info@example.org')).email, '');
});

test('IPTV-related businesses with advertised phone links qualify, unrelated sites do not',async()=>{
 const {verifyBusiness}=await import('../worker/research.js');
 const check=text=>verifyBusiness(business,new Set([business.source]),async()=>new Response(
   'Example Company '+text+' <a href="https://wa.me/12025550101">Contact</a>',{headers:{'content-type':'text/html'}}));
 const row=await check('Hotel IPTV software integration');
 assert.equal(row.whatsapp,business.phone);
 assert.equal(row.country,'');
 assert.equal(await check('Hotel management software'),undefined);
 assert.equal(await check('Unauthorized IPTV subscriptions'),undefined);
});
