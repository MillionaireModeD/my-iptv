import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignFromTemplate, campaignNotificationRecipients, campaignNotificationUrl } from '../public/core.js';

const day = 86400000;
const now = Date.now();
const customers = [
  { id: 'soon', email: 'soon@example.com', expiresAt: now + 2 * day },
  { id: 'long', email: 'long@example.com', expiresAt: now + 30 * day },
  { id: 'expired', email: 'expired@example.com', expiresAt: now - 2 * day },
  { id: 'trial', isTrial: true, expiresAt: now + day },
  { id: 'noemail', expiresAt: now + day },
  { id: 'unsub', unsub: true, expiresAt: now + day },
  { id: 'disabled', status: 'disabled', expiresAt: now + day },
  { id: 'reseller-order', rsOrder: true, expiresAt: now + day },
];
const resellers = [{ id: 'rs' }, { id: 'paused', status: 'paused' }, { id: 'optout', unsub: true }];
const managers = [{ id: 'agent' }, { id: 'disabled', status: 'disabled' }];
const ids = (audience, days = 7) => campaignNotificationRecipients(audience, customers, resellers, managers, days);
const settings = { branding: { appName: 'INTPROTO-TV' }, email: { appUrl: 'https://intproto-tv.store/' } };

test('promotion notifications never broaden the selected customer segment', () => {
  assert.deepEqual(ids('expiring'), ['c:soon', 'c:trial', 'c:noemail']);
  assert.deepEqual(ids('expiring', 1), ['c:trial', 'c:noemail']);
  assert.deepEqual(ids('expired'), ['c:expired']);
  assert.deepEqual(ids('trial'), ['c:trial']);
  assert.deepEqual(ids('active'), ['c:soon', 'c:long', 'c:noemail']);
  assert.deepEqual(ids('paying'), ['c:soon', 'c:long', 'c:expired', 'c:noemail']);
  assert.deepEqual(ids('all'), ['c:soon', 'c:long', 'c:expired', 'c:trial', 'c:noemail']);
  assert.deepEqual(ids('resellers'), ['r:rs']);
  assert.deepEqual(ids('managers'), ['m:agent']);
  assert.deepEqual(ids('unrecognized'), []);
  assert.deepEqual(campaignNotificationRecipients('expiring', [], resellers, managers, 7), []);
});

test('Christmas pushes open support even for legacy copied templates', () => {
  for (const templateId of ['christmas-20-special', 'christmas-20-renewal', 'christmas-30-exclusive', 'christmas-30-mega']) {
    const campaign = campaignFromTemplate(templateId);
    assert.equal(campaign.link, '{support}');
    assert.equal(campaignNotificationUrl(settings, campaign), 'https://intproto-tv.store/support');
    assert.equal(campaignNotificationUrl(settings, { ...campaign, link: '{trial}' }), 'https://intproto-tv.store/support');
    assert.equal(campaignNotificationUrl(settings, { ...campaign, link: '/support?x=1&y=2' }), '/support?x=1&y=2');
  }
  const renewal = campaignFromTemplate('christmas-20-renewal');
  assert.equal(renewal.audience, 'expiring');
  assert.equal(campaignNotificationUrl(settings, { link: '{trial}', audience: 'trial' }), 'https://intproto-tv.store/freetrial');
  assert.equal(campaignNotificationUrl(settings, { link: '{unknown}', audience: 'resellers' }), '/rsl?tab=buy');
  assert.equal(campaignNotificationUrl(settings, { link: 'javascript:alert(1)', audience: 'managers' }), '/intprototv');
});
