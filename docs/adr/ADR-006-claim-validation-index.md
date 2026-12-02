# ADR-006: Owner/term index for claim validation

Status: Proposed implementation, local tests passed; cloud measurements pending.

## Context
V6 Performance & Cost requires a measured critical path, bottleneck, improvement, before/after evidence and cost. V5 `saveClaim()` retrieves all claims in a term twice for a valid SUBMITTED request; it sorts and filters them for the authenticated owner. Keep current routes, authorization, workflow, history and frontend contract.

## Decision
Add `owner-term-index` (HASH ownerSub, RANGE term, INCLUDE typeId/course/date/sessions/status/hours/createdAt). `claimId`, `ownerSub`, `term` are index/table keys automatically projected. Use server-derived user.sub, never client owner. Read all pages once per request and reuse only within that request. Baseline still performs two term-index queries for a successful submission. Keep the original term-index for reporting and other existing paths. Instrument validation-query elapsed time, consumed capacity, item count, page count without PII. Mode selected server-side through SAM parameter; default baseline allows rollback. Deploy to a separate V6 stack first.

## Alternatives
- Reuse original term query only: no additional index write/storage cost, still reads all claims in the term; useful for tiny workloads.
- FilterExpression on term-index: less data returned but not less capacity consumed by the read.
- Owner/term INCLUDE index: reads only matching owner's term, fewer bytes, no extra migration attribute; costs index writes and storage.
- DAX/Redis: additional service cost and cache consistency complexity, not necessary before measuring.
- Transactional guard/aggregate table: could enforce uniqueness and daily hours atomically; different correctness scope and higher migration complexity.

## Consequences
Index is eventually consistent, as is original term-index. Reuse means the duplicate check does not take a second snapshot. Neither old nor new path guarantees duplicate/hour invariants for concurrent submissions; do not claim atomic prevention. A production release needing strict guarantees must use transactionally maintained uniqueness/hour guard records and migration tests. Index backfill must be ACTIVE before optimized rollout. Read savings must outweigh write/storage/backfill/log costs; measure before choosing production mode. Baseline and optimized benchmark on same index-enabled disposable stack: isolates read path, not full infrastructure cost. DryRun avoids mutation and tests only validation; smoke test checks normal API workflow separately.

References: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.html ; https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadConsistency.html ; https://aws.amazon.com/dynamodb/pricing/
