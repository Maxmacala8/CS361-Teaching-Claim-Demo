import test from 'node:test';
import assert from 'node:assert/strict';
import { createValidationReader, dailyHours, hasDuplicate } from '../claim-validation.mjs';
const b = { term:'1/2569', typeId:'T-UG', date:'2026-07-01', claimId:'self' };
const common = {term:b.term, ownerSub:'owner', typeId:b.typeId, date:b.date, course:'CS361', status:'SUBMITTED', hours:2};
const rows = [
  {...common, claimId:'self', hours:8}, {...common, claimId:'other-owner', ownerSub:'other', hours:8},
  {...common, claimId:'draft', status:'DRAFT', hours:8}, {...common, claimId:'returned', status:'RETURNED', hours:8},
  {...common, claimId:'rejected', status:'REJECTED', hours:8}, {...common, claimId:'other-type', typeId:'T-GRAD', hours:8},
  {...common, claimId:'other-term', term:'2/2569', hours:8}, {...common, claimId:'other-date', date:'2026-07-02', hours:8},
  {...common, claimId:'multi', status:'SIGNED_DOCS_RECEIVED', sessions:['2026-07-01','2026-07-02'], hours:6},
  {...common, claimId:'paid', status:'PAID', course:'CS362'},
];
for (const mode of ['baseline','optimized']) test(`${mode}: correct hours, duplicate, pagination, query reuse`, async () => {
  const calls=[], logs=[];
  const read=createValidationReader({table:'claims', term:b.term, ownerSub:'owner', mode, log:s=>logs.push(s), query:async input=>{
    calls.push(input);
    const matches=rows.filter(c=>c.term===input.ExpressionAttributeValues[':t'] && (!input.ExpressionAttributeValues[':o'] || c.ownerSub===input.ExpressionAttributeValues[':o']));
    const start=input.ExclusiveStartKey?.offset||0, page=matches.slice(start,start+3);
    return {Items:page, LastEvaluatedKey:start+3<matches.length?{offset:start+3}:undefined, ConsumedCapacity:{CapacityUnits:0.5}};
  }});
  assert.equal(dailyHours(await read(),b,'owner'),5);
  assert.equal(hasDuplicate(await read(),b,'owner','CS361'),true);
  assert.equal(hasDuplicate(await read(),b,'owner','NEW'),false);
  assert.equal(logs.length,mode==='baseline'?3:1);
  assert.ok(calls.every(c=>c.IndexName===(mode==='baseline'?'term-index':'owner-term-index')));
  assert.ok(calls.every(c=>c.ReturnConsumedCapacity==='TOTAL'));
});
test('zero rows and no reuse across invocations', async()=>{
  let n=0;
  const make=()=>createValidationReader({table:'claims',term:b.term,ownerSub:'owner',mode:'optimized',log:()=>{},query:async()=>{n++;return {Items:[]};}});
  const read=make(); assert.deepEqual(await read(),[]); await read(); await make()(); assert.equal(n,2);
});
test('invalid mode rejected; errors propagate rather than silently bypass validation', async()=>{
  assert.throws(()=>createValidationReader({mode:'oops'}));
  const read=createValidationReader({table:'claims',term:b.term,ownerSub:'owner',mode:'optimized',query:async()=>{throw Error('DB failed');}});
  await assert.rejects(read,/DB failed/);
});
