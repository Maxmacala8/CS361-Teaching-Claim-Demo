// V6: dependency-injected query reader; no cached claim data across invocations.
import { performance } from 'node:perf_hooks';
export const VALIDATION_INDEX = 'owner-term-index';
export const COUNTED = ['SUBMITTED', 'VERIFIED', 'APPROVED', 'SIGNED_DOCS_RECEIVED', 'PAID'];
export const sessionsOf = c => Array.isArray(c.sessions) && c.sessions.length ? c.sessions : [c.date];

export function createValidationReader({ query, table, term, ownerSub, mode = 'baseline', log = console.log }) {
  if (!['baseline', 'optimized'].includes(mode)) throw new Error('Invalid validation mode');
  let cached;
  return async function read() {
    if (mode === 'optimized' && cached) return cached;
    const start = performance.now();
    let key, pages = 0, rru = 0;
    const items = [];
    const optimized = mode === 'optimized';
    do {
      const out = await query({
        TableName: table, IndexName: optimized ? VALIDATION_INDEX : 'term-index',
        KeyConditionExpression: optimized ? '#o = :o AND #t = :t' : '#t = :t',
        ExpressionAttributeNames: optimized ? {'#o': 'ownerSub', '#t': 'term'} : {'#t': 'term'},
        ExpressionAttributeValues: optimized ? {':o': ownerSub, ':t': term} : {':t': term},
        ReturnConsumedCapacity: 'TOTAL',
        ...(key ? {ExclusiveStartKey: key} : {}),
      });
      items.push(...(out.Items || []));
      pages++;
      rru += out.ConsumedCapacity?.CapacityUnits ?? 0;
      key = out.LastEvaluatedKey;
    } while (key && Object.keys(key).length);
    // Preserve existing ordering for the daily-hours calculation.
    items.sort((a,b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    log('V6_VALIDATION ' + JSON.stringify({ mode, pages, items: items.length, rru, ms: +(performance.now()-start).toFixed(3) }));
    if (optimized) cached = items;
    return items;
  };
}

export function dailyHours(items, b, ownerSub) {
  return items.filter(c => c.claimId !== b.claimId && c.ownerSub === ownerSub &&
    c.typeId === b.typeId && sessionsOf(c).includes(b.date) && COUNTED.includes(c.status))
    .reduce((sum,c) => sum + Number(c.hours) / sessionsOf(c).length, 0);
}
export function hasDuplicate(items, b, ownerSub, course) {
  return items.some(c => c.claimId !== b.claimId && c.ownerSub === ownerSub &&
    COUNTED.includes(c.status) && c.typeId === b.typeId && c.course === course && sessionsOf(c).includes(b.date));
}
