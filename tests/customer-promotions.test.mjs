import {test} from 'node:test';
import assert from 'node:assert/strict';
import {customerOffers,captureInterest,operate,unsubscribeCredit,finishEmail} from '../worker/promotions.js';
import {initialPromotions} from '../public/promotion-resellers.js';
import {inquiryFields} from '../public/promotion-directory.js';
test('direct inquiry extraction keeps only contact fields and rejects ambiguous messages',()=>{
 assert.deepEqual(inquiryFields('TV help +1 202 555 0101 test@example.org'),{phone:'+12025550101',email:'test@example.org'});
 assert.throws(()=>inquiryFields('a@example.org b@example.org'));
});
test('customer requests keep separate channel permissions, approval, suppression and send history',()=>{
 const d=initialPromotions(); customerOffers(d);
 const x={name:'Example',email:'ex@example.org',phone:'+12025550101',whatsapp:'+12025550101'};
 assert.equal(captureInterest(d,x),false);
 assert.equal(captureInterest(d,{...x,emailOffers:true}),true);
 assert.equal(captureInterest(d,{...x,emailOffers:true}),false);
 const call=(action,opts={})=>operate(d,{owner:true,actor:'Owner'},{action,revision:d.revision,id:d.leads[0].id,template:'subscription20',lang:'en',...opts});
 assert.throws(()=>call('mailpreview'));
 call('activate',{confirm:true});
 assert.throws(()=>call('open'));
 const mail=call('mailsend',{confirm:true});
 assert.match(mail.html,/#unsub=cp-/);
 assert.doesNotMatch(mail.html,/reseller/i);
 assert.match(mail.html,/20%/);
 finishEmail(d,mail.key,mail.receipt,true);
 assert.throws(()=>call('mailsend',{confirm:true}));
 unsubscribeCredit(d,d.leads[0].emailToken);
 assert.throws(()=>call('mailpreview'));
 call('remove');
 assert.equal(captureInterest(d,{...x,whatsappOffers:true}),false);
 assert.ok(captureInterest(d,{...x,phone:'+12025550102',whatsapp:'+12025550102',email:'two@example.org',whatsappOffers:true}));
 assert.throws(()=>call('mailpreview',{id:d.leads[1].id}));
 assert.match(call('open',{id:d.leads[1].id}).url,/wa.me/);
});

import {customerReviewRows} from '../public/core.js';
import {filterProspects} from '../worker/promotions.js';
test('owner review projects only contact fields and suppresses duplicates across sources',()=>{
 const d=initialPromotions();
 const customers=[
 {id:'1',name:'Trial',phone:'+1 202 555 0100',email:'A@example.org',loginPassword:'secret',passwordHash:'secret',lineUsername:'secret',note:'secret',isTrial:true},
 {id:'2',phone:'+12025550100'},
 {id:'3',email:'blocked@example.org'},
 {id:'4',email2:'blocked@example.org',unsub:true},
 {id:'5',whatsapp:'+12025550101'},
 {id:'6',email:'bounced@example.org'},
 {id:'7',phone:'+12025550103',status:'disabled'},
 {id:'8',email:'expired@example.org',expiresAt:10},
 {id:'9',name:'Paid',phone:'+12025550105',expiresAt:50000}
 ];
 d.leads.push({status:'Removed',aliases:['+12025550101']});
 const prospects=filterProspects(d,customerReviewRows(customers,[
  {id:'t',name:'New inquiry',status:'pending',phone:'+12025550102'},
  {id:'done',status:'done',phone:'+12025550104'}
 ],{'bounced@example.org':true},1000));
 assert.deepEqual(prospects.map(p=>p.status),['Trial inquiry','Trial','Expired','Active']);
 assert.equal(prospects[1].email,'a@example.org');
 assert.ok(!JSON.stringify(prospects).includes('secret'));
 assert.ok(prospects.every(p=>p.consent==='Not recorded'));
 assert.equal(d.leads.length,1);
});

import {organicContacts} from '../public/core.js';
test('organic view excludes previous customers, trial requests, opt-outs and duplicates',()=>{
 const d=initialPromotions();customerOffers(d);
 const x={name:'Visitor',country:'Canada',interest:'Free trial',phone:'+12025550101',email:'test@example.org',emailOffers:true,platform:'facebook'};
 assert.ok(captureInterest(d,x));
 const lead=d.leads[0];
 assert.equal(lead.interest,x.interest);
 assert.equal(lead.country,x.country);
 assert.equal(organicContacts([lead,lead],[]).length,1);
 assert.equal(organicContacts([lead],[{email2:'TEST@example.org'}]).length,0);
 assert.equal(organicContacts([lead],[{whatsapp:'+1 202 555 0101'}]).length,0);
 assert.equal(organicContacts([{...lead,actor:'Free trial form'}],[]).length,0);
 assert.equal(organicContacts([lead],[],{'test@example.org':true}).length,0);
 unsubscribeCredit(d,lead.emailToken);
 assert.equal(organicContacts([lead],[]).length,0);
});
