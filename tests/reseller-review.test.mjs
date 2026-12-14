import test from 'node:test';
import assert from 'node:assert/strict';
import {stageReviews,operate} from '../worker/promotions.js';
import {initialPromotions} from '../public/promotion-resellers.js';
test('review results stay private until owner verifies and never imply consent',()=>{
 const d=initialPromotions(), owner={owner:true,actor:'owner'}, staff={rights:['view','add']};
 const row={name:'Example',phone:'+12025550100',source:'https://example.org',email:'test@example.org'};
 assert.equal(stageReviews(d,[row,row]),1);
 assert.equal(d.leads.length,0);
 assert.deepEqual(operate(d,staff,{action:'read'}).reviews,[]);
 const b={action:'verify',revision:d.revision,id:d.reviews[0].id,proof:'verified reseller contract'};
 assert.throws(()=>operate(d,staff,b));
 assert.throws(()=>operate(d,owner,{...b,proof:''}));
 const verified=operate(d,owner,b);
 assert.equal(verified.lead,d.leads[0].id);
 assert.equal(d.leads[0].consent,'Unknown');
 assert.equal(d.leads[0].emailAt,undefined);
 assert.equal(stageReviews(d,[row]),0);
 const other={...row,phone:'+12025550101',email:'second@example.org'};
 assert.equal(stageReviews(d,[other]),1);
 operate(d,owner,{action:'dismiss',revision:d.revision,id:d.reviews[0].id});
 assert.equal(stageReviews(d,[other]),0);
});

import {installPanelOffers} from '../worker/promotions.js';
import {creditMail,renderOffer} from '../public/promotion-resellers.js';
test('panel offers are one-time drafts with matching WhatsApp and email terms',()=>{
 const d=initialPromotions(), count=d.templates.length;
 installPanelOffers(d,[{credits:20,price:499.99}],'USD');
 const [quote,t]=d.templates;
 assert.equal(t.price,399.99);
 assert.equal(t.enabled,false);
 assert.equal(quote.approved,false);
 const c={name:'A&B'};
 const mail=creditMail(t,c,'en','token');
 assert.equal(mail.message,renderOffer(t,c));
 assert.match(mail.html,/399.99/);
 assert.match(mail.html,/A&amp;B/);
 assert.match(mail.subject,/20% on 20/);
 assert.doesNotMatch(mail.message,/\[/);
 d.templates.shift();
 installPanelOffers(d,[],'USD');
 assert.equal(d.templates.length,count+1);
 const empty=initialPromotions();
 installPanelOffers(empty,[],'USD');
 assert.throws(()=>operate(empty,{owner:true},{action:'activate',template:empty.templates[1].id,revision:empty.revision,confirm:true}),/Fill all/);
});

test('reseller links appear on every channel and package migration requires reapproval',()=>{
 const d=initialPromotions();
 installPanelOffers(d,[{credits:20,price:100}],'USD');
 const t=d.templates[1];
 Object.assign(t,{title:'Credit package & subscription panel · 10% off',discount:10,price:90,approved:true,enabled:true});
 installPanelOffers(d,[],'USD');
 assert.equal(t.price,80);
 assert.equal(t.approved,false);
 assert.equal(t.enabled,false);
 for(const template of [...d.templates,{title:'custom',body:'Custom offer'}]){
  const mail=creditMail(template,{name:'Shop'});
  for(const url of ['https://intproto-tv.com/reseller/','https://intproto-tv.store/support','https://intproto-tv.store/freetrial']){
   assert.ok(mail.html.includes('href="'+url+'"'));
   assert.equal(mail.message.split(url).length,2);
  }
 }
});
