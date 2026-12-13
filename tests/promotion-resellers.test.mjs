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
