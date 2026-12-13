import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeResellerPhone,createResellerLead,changeResellerStatus} from '../public/promotion-resellers.js';
test('international phone normalization',()=>{
 assert.equal(normalizeResellerPhone('+1 (202) 555-0100'),'+12025550100');
 assert.throws(()=>normalizeResellerPhone('123'));
});
test('new leads always start pending and require source',()=>{
 const lead=createResellerLead({phone:'+12025550100',name:'Example business',source:'https://example.com',status:'Accepted'});
 assert.equal(lead.status,'Pending');
 assert.throws(()=>createResellerLead({phone:lead.phone,name:lead.name,source:'http://example.com'}));
});
test('status updates and suppression',()=>{
 const lead=createResellerLead({phone:'+12025550100',name:'Example business',source:'https://example.com'});
 assert.equal(changeResellerStatus(lead,'On trial').status,'On trial');
 assert.throws(()=>changeResellerStatus(lead,'Unknown'));
 assert.throws(()=>changeResellerStatus(changeResellerStatus(lead,'Removed'),'Pending'));
});

import {creditPromotions,personalizeCreditPromotion,creditPromotionHtml} from '../public/promotion-resellers.js';
test('five default offers are disabled and require approval',()=>{
 assert.equal(creditPromotions.length,5);
 assert.ok(creditPromotions.every(t=>!t.approved&&!t.enabled));
});
test('personalization replaces known fields without inventing missing ones',()=>{
 assert.equal(personalizeCreditPromotion({body:'Hello [Reseller Name] — [Price]'},{'Reseller Name':'Example'}),'Hello Example — [Price]');
});
test('HTML email escapes untrusted values and includes opt-out text',()=>{
 const html=creditPromotionHtml(creditPromotions[0],{'Reseller Name':'<script>alert(1)</script>','Website':'https://intproto-tv.store'});
 assert.ok(html.includes('&lt;script&gt;'));
 assert.ok(!html.includes('<script>'));
 assert.ok(html.includes('opt out'));
});
