// Local mock evidence: counts records and logical queries, not AWS latency/RCU.
import { createValidationReader, dailyHours, hasDuplicate } from '../../backend/claim-validation.mjs';
import assert from 'node:assert/strict';
const term='1/2569', ownerSub='test-owner', b={term,typeId:'T-UG',date:'2026-07-01'};
const results=[];
for (const n of [100,1000,10000]) {
  const rows=Array.from({length:n},(_,i)=>({claimId:`test-${i}`,ownerSub:i<10?ownerSub:`other-${i%100}`,term,typeId:b.typeId,date:'2026-07-02',course:'CS361',status:'SUBMITTED',hours:2}));
  for (const mode of ['baseline','optimized']) {
    const logs=[];
    const read=createValidationReader({table:'mock',term,ownerSub,mode,log:s=>logs.push(JSON.parse(s.slice('V6_VALIDATION '.length))),query:async q=>{
      const selected=rows.filter(c=>c.term===q.ExpressionAttributeValues[':t']&&(!q.ExpressionAttributeValues[':o']||c.ownerSub===q.ExpressionAttributeValues[':o']));
      const offset=q.ExclusiveStartKey?.offset||0; const items=selected.slice(offset,offset+100);
      return {Items:items,LastEvaluatedKey:offset+100<selected.length?{offset:offset+100}:undefined};
    }});
    assert.equal(dailyHours(await read(),b,ownerSub),0);assert.equal(hasDuplicate(await read(),b,ownerSub,'CS361'),false);
    results.push({term_rows:n,owner_rows:10,mode,logical_queries:logs.length,items_read:logs.reduce((a,l)=>a+l.items,0),mock_pages:logs.reduce((a,l)=>a+l.pages,0),validation:'pass'});
  }
}
console.log(JSON.stringify({source:'Local mocked query; no AWS latency or RRU measured. Mock page size=100 records.',results},null,2));
