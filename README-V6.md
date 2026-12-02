# V6: Performance & Cost

[กลับไปที่ README หลัก](README.md)

**Goal:** ลดเวลาและต้นทุนในการตรวจสอบคำขอเบิกค่าตอบแทน โดยรักษากฎการเบิก สิทธิ์ผู้ใช้ และ Workflow เดิมไว้ ไม่ต้องเปลี่ยน Frontend หรือเพิ่มบริการ AWS ใหม่

### 1. Critical Path และ Bottleneck

เลือกปรับปรุง `POST /claims` ใน `saveClaim()` โดยเน้น 2 ขั้นตอน ได้แก่ การตรวจสอบชั่วโมงเบิกสะสมต่อวัน (Daily Hours Validation) และการตรวจสอบคำขอซ้ำ (Duplicate Validation)

ก่อนปรับปรุง ระบบ Query `term-index` เพื่ออ่านคำขอทั้งหมดในภาคการศึกษาแล้วกรองตามเจ้าของและเงื่อนไขใน Lambda สำหรับคำขอ `SUBMITTED` ที่ผ่านการตรวจสอบจะอ่านข้อมูล 2 รอบ แม้เป็นข้อมูลชุดเดียวกัน เมื่อทดสอบกับ 1,000 คำขอ พบว่าอ่านรวม 2,000 รายการต่อ Request และใช้เวลา Query/จัดเรียงข้อมูลเฉลี่ย 1,776.21 ms จาก Lambda Duration เฉลี่ย 1,984.52 ms (ประมาณ 89.5%) จึงเลือกแก้ Bottleneck ที่การอ่านข้อมูลเพื่อ Validation

### 2. Architecture และ Optimization

เพิ่ม DynamoDB Global Secondary Index (GSI) ชื่อ `owner-term-index` เพื่อ Query เฉพาะคำขอของเจ้าของในภาคการศึกษาที่เกี่ยวข้อง และใช้ผล Query เดียวกันสำหรับทั้งสองกฎภายใน Request เดียว ไม่เก็บ cache ข้าม Lambda invocation

| Configuration | `term-index` (เดิม) | `owner-term-index` (V6) |
| --- | --- | --- |
| Partition key | `term` | `ownerSub` |
| Sort key | — | `term` |
| Projection | `ALL` | `INCLUDE` |
| Logical queries ต่อคำขอ SUBMITTED ที่ผ่าน Validation | 2 | 1 |
| ขอบเขตข้อมูล | ทุกคนในภาคการศึกษา | เฉพาะเจ้าของและภาคการศึกษา |

Index ใหม่เก็บ `typeId`, `course`, `date`, `sessions`, `status`, `hours`, `createdAt` และ DynamoDB นำ Primary Key `claimId` รวมไว้โดยอัตโนมัติ รองรับ pagination เมื่อผล Query มีหลายหน้า และยังเก็บ `term-index` เดิมไว้สำหรับเส้นทางอื่นและโหมด Baseline

```mermaid
flowchart TD
    A[POST /claims] --> B[saveClaim]
    B --> C{VALIDATION_MODE}
    C -->|baseline| D[term-index: อ่านทั้งภาค 2 รอบ]
    C -->|optimized| E[owner-term-index: อ่านเฉพาะเจ้าของและภาค]
    E --> F[Reuse ผล Query ภายใน Request]
    D --> G[Daily Hours / Duplicate Validation]
    F --> G
    G --> H{ผ่านกฎหรือไม่}
    H -->|ไม่ผ่าน| I[Reject 400 / 409]
    H -->|ผ่าน| J{dryRun?}
    J -->|true| K[200 OK ไม่บันทึก]
    J -->|false| L[บันทึกคำขอและ History ตาม Workflow เดิม]
```

กำหนดโหมดผ่าน Environment Variable `VALIDATION_MODE` (`baseline` หรือ `optimized`) และ SAM parameter `ValidationMode` เพื่อให้ทดลอง Before–After และสลับกลับ Baseline ได้โดยไม่ต้องลบ Index

รายละเอียดทางเลือกและข้อแลกเปลี่ยน: [ADR-006 — Claim Validation Index](docs/adr/ADR-006-claim-validation-index.md)

### 3. Benchmark Methodology

ทดลองจริงบน AWS Academy Learner Lab วันที่ 2 ธันวาคม 2026 (UTC) ใน Stack ทดสอบ `claim-v6-test` ซึ่งแยกจากระบบหลัก

| Parameter | Value |
| --- | --- |
| Region | `us-east-1` |
| Dataset | Synthetic claims 1,000 รายการในภาคเดียวกัน |
| คำขอของเจ้าของที่ทดสอบ | 10 รายการ |
| Lambda | Node.js 24.x, x86_64, 128 MB |
| Warm-up | 5 ครั้งต่อโหมด (ไม่นับในผลวัด) |
| Measured requests | 50 ครั้งต่อโหมด แบบ sequential |
| Warm / cold samples | 50 / 0 ทั้งสองโหมด |
| Workload | `POST /claims`, `SUBMITTED`, `dryRun: true` |

ใช้ชุดข้อมูลและ payload เดียวกันในทั้งสองโหมดโดยไม่ Seed ซ้ำระหว่างการเปรียบเทียบ ใช้ IAM-authorized direct Lambda invocation พร้อม synthetic JWT context เพื่อวัด Validation โดยไม่เขียนคำขอจริง ไม่ใช่การวัด End-to-End จาก Browser ผ่าน API Gateway/Cognito โดย `invoke_ms` รวม AWS SDK/network, `lambda_ms` มาจาก Lambda REPORT, `validation_ms` คือผลรวมเวลา Query และจัดเรียงข้อมูล และ RRU มาจาก `ReturnConsumedCapacity` ของ Validation Query

P50 ใช้ median และ P95 ใช้ nearest rank ของ warm samples; ค่า mean คำนวณจาก samples ที่วัดจริง

### 4. Before–After Results (Actual AWS measurements)

| Metric | Baseline | Optimized | Reduction |
| --- | ---: | ---: | ---: |
| Lambda Duration mean (ms) | 1,984.52 | 103.33 | 94.79% |
| Lambda P50 (ms) | 2,005.235 | 102.275 | 94.90% |
| **Lambda P95 (ms)** | **2,608.65** | **148.22** | **94.32%** |
| Invoke P95 (ms) | 2,639.897 | 180.512 | 93.16% |
| Validation mean (ms) | 1,776.21 | 32.92 | 98.15% |
| **Validation P95 (ms)** | **2,101.175** | **40.353** | **98.08%** |
| Billed Duration mean (ms) | 1,985.02 | 103.88 | 94.77% |
| Logical queries / request | 2 | 1 | 50.00% |
| DynamoDB pages / request | 2 | 1 | 50.00% |
| **Items read / request** | **2,000** | **10** | **99.50%** |
| **Validation RRU / request** | **104** | **0.5** | **99.52%** |

Lambda Duration เฉลี่ยเร็วขึ้นประมาณ **19.21 เท่า** และปริมาณ Read Units ลดลง **208 เท่า** สำหรับ workload ที่ทดลอง โดยไม่ได้เพิ่ม Lambda Memory ผลการตรวจสอบ Business Logic ทั้ง 5 กรณีให้ HTTP status และ response body ตรงกันทั้งสองโหมด

หลักฐาน: [Baseline JSON](docs/v6/claim-v6-test-1000-baseline.json) · [Optimized JSON](docs/v6/claim-v6-test-1000-optimized.json) · [Comparison JSON](docs/v6/claim-v6-test-1000-comparison.json)

### 5. Cost Analysis และ Trade-offs

ใช้สมมติฐานราคา DynamoDB Standard On-demand ใน `us-east-1` ที่ $0.125 ต่อ 1 ล้าน RRU, $0.625 ต่อ 1 ล้าน WRU และ Lambda x86 compute ที่ $0.0000166667 ต่อ GB-second เพื่อประมาณค่าใช้จ่าย (ก่อน Free Tier) ไม่ใช่ยอด Billing จริง

| ต้นทุนต่อ 10,000 Validation Requests | Baseline | Optimized |
| --- | ---: | ---: |
| Validation read units | 1,040,000 | 5,000 |
| DynamoDB Validation Reads (USD) | $0.130000 | $0.000625 |
| Lambda Compute (USD, 128 MB) | $0.041355 | $0.002164 |
| ค่าเขียน GSI เพิ่มเติม (สมมติ 10,000 WRU) | $0 | $0.006250 |
| **รวมเฉพาะรายการที่วิเคราะห์** | **$0.171355** | **$0.009039** |

- Read cost = RRU/request × จำนวน requests × $0.125 / 1,000,000; ลดลง **99.52%**
- Lambda compute = mean billed ms / 1,000 × 0.125 GB × จำนวน requests × $0.0000166667
- ผล Seed จริง 1,000 synthetic inserts ใช้ Base Table 1,000 WRU, `term-index` 1,000 WRU และ `owner-term-index` เพิ่ม 1,000 WRU โดยไม่มี retries (ไม่ใช่ต้นทุนของทุกประเภท update)
- ตัวอย่างรวมข้างต้นลดลงประมาณ **94.73%** ภายใต้สมมติฐานว่ามี 10,000 incremental GSI WRU ใน workload นั้น; ไม่ได้หมายความว่าทุก Validation Request เขียนข้อมูลจริง

ข้อแลกเปลี่ยน: เพิ่มค่าเขียนและ Storage ของ GSI, การ Backfill และความซับซ้อนของ Index แต่ลดข้อมูลที่อ่านได้มากเมื่อภาคการศึกษามีคำขอจากผู้ใช้หลายคน ทางเลือกที่ไม่เพิ่ม GSI คือ reuse ผล Query ของ `term-index` ซึ่งลดการอ่านซ้ำได้แต่ยังอ่านข้อมูลทั้งภาค; การใช้ FilterExpression ไม่ลด RRU ของรายการที่ต้องอ่านก่อนกรอง จึงเลือก GSI แบบ INCLUDE แทนการเพิ่ม DAX/Redis

ทั้งสองโหมด Benchmark ใช้ Stack ที่มี GSI ใหม่อยู่แล้วเพื่อแยกวัด read path; ค่าเขียน GSI ในตารางเป็นการประมาณผลกระทบของการเพิ่ม Index เทียบกับสถาปัตยกรรมเดิม ไม่ใช่ write benchmark ก่อน–หลังโดยตรง ยังไม่รวม Storage, Backfill, CloudWatch, API Gateway, Cognito, S3, Lambda request charge, ค่าอ่านส่วนอื่น หรือ Free Tier ผลประหยัดจริงขึ้นกับรูปแบบการใช้งาน ขนาดข้อมูล และราคาขณะใช้งาน

หลักฐาน: [Seed Results](docs/v6/claim-v6-test-1000-seed.json) · [AWS DynamoDB Pricing](https://aws.amazon.com/dynamodb/pricing/) · [AWS Lambda Pricing](https://aws.amazon.com/lambda/pricing/)

### 6. Correctness & Regression Testing

| Test | Result |
| --- | ---: |
| Local Unit Test (mock) | PASS 4/4 |
| Baseline functional checks | PASS 5/5 |
| Optimized functional checks | PASS 5/5 |
| API Gateway / Cognito Smoke Test | PASS 13/13 |
| Real Submission Test (test stack) | PASS 8/8 |
| **รวม checks ที่รายงาน** | **35/35** |

Functional checks ทั้งสองโหมด: คำขอถูกต้อง (200), คำขอซ้ำ (409), ชั่วโมงเกินเกณฑ์ (400), เอกสารไม่ครบ (400) และต่างรายวิชาในวันเดียวกันเมื่อไม่เกินเกณฑ์ (200)

Smoke Test ครอบคลุม public endpoints, JWT, การบันทึกร่าง, server-side amount calculation (800 บาท), History, BOLA protection และการลบร่างโดยเจ้าของ ส่วน Real Submission Test ตรวจ Presigned URL, S3 upload, การยื่น `SUBMITTED` จริง, ยอดเงิน, การบันทึกใน DynamoDB, History, GSI และการปฏิเสธคำขอซ้ำหลัง GSI propagation

Real Submission Test ใช้สคริปต์ทดสอบแยกใน CloudShell; commit `fa8625f` เก็บผล JSON แต่ไม่ได้รวมสคริปต์ดังกล่าวไว้

หลักฐาน: [Unit Test](docs/v6/local-unit-test.tap) · [Smoke Test](docs/v6/smoke-claim-v6-test-20261202T111917Z.log) · [Real Submission Test](docs/v6/real-submit-20261202T113120Z.json)

### 7. Production Deployment & Verification

นำ V6 ไปใช้ในระบบหลักของกลุ่มหลังทดสอบ Stack แยกสำเร็จ โดยสำรอง Lambda code/configuration และ DynamoDB `Claims`, ตรวจสอบ Index keys ของข้อมูลเดิม 337 รายการ, เพิ่ม `owner-term-index` จน `ACTIVE` และตรวจนับได้ 337 รายการตรงกับตารางหลัก จากนั้นตรวจไฟล์ release ตรงกับโค้ดที่ผ่านการทดสอบและอัปเกรด Lambda `claim-api` เป็น Baseline ก่อนสลับเป็น Optimized

| Resource / Check | Result |
| --- | --- |
| Lambda `claim-api` | Active / Successful |
| `VALIDATION_MODE` | `optimized` |
| DynamoDB `Claims` | `term-index` และ `owner-term-index` ACTIVE |
| Frontend / Hosting / API URL / Cognito | คงเดิม |
| เว็บไซต์จริง | Login และ Dashboard โหลดข้อมูลได้ |
| Duplicate validation ผ่านเว็บไซต์จริง (`dryRun`) | HTTP 409 Conflict ตามคาด |

CloudWatch ของ Lambda ระบบหลักพบ `V6_VALIDATION` ในโหมด `optimized` จริง เช่น Query ที่อ่าน 11 รายการ ใช้ 1 page, 0.5 RRU และ 60.402 ms ข้อมูลนี้เป็นหลักฐานการเปิดใช้งานจริง ไม่ใช่ชุด Benchmark Before–After ของระบบหลัก

หลักฐาน: [Production Config](docs/v6/production-config.json) · [Production Validation Log](docs/v6/production-validation.log) · [V6 Implementation Commit](https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo/commit/fa8625f)

### 8. วิธีทำซ้ำการทดลอง (AWS CloudShell)

ต้องมี Node.js 20+ สำหรับ Local Test และ AWS CLI, AWS SAM CLI, Python 3 + boto3, สิทธิ์ Learner Lab และ LabRole สำหรับการทดลอง AWS ใช้เฉพาะ Stack ทดสอบใหม่ที่ขึ้นต้น `claim-v6-` และ synthetic data ห้ามรัน Seed หรือ Destroy กับระบบหลัก

```bash
# Local tests / syntax check (ไม่ใช้ AWS credentials)
node --test backend/test/claim-validation.test.mjs
node --check backend/index.mjs
node infra/v6/local-model.mjs
```

```bash
# AWS benchmark — run from repository root
export AWS_REGION=us-east-1
STACK=claim-v6-test

# ใช้ Stack แยกที่ว่างหรือเปลี่ยนชื่อเป็น Stack ทดสอบใหม่
VALIDATION_MODE=baseline bash infra/deploy.sh "$STACK"
python3 infra/v6/benchmark.py seed --stack "$STACK" --count 1000
python3 infra/v6/benchmark.py run --stack "$STACK" --count 1000 --mode baseline

# ใช้ dataset เดิม ไม่ Seed ซ้ำ
VALIDATION_MODE=optimized bash infra/deploy.sh "$STACK"
python3 infra/v6/benchmark.py run --stack "$STACK" --count 1000 --mode optimized
python3 infra/v6/benchmark.py compare --stack "$STACK" --count 1000 --rru-price 0.125

# Regression ผ่าน API Gateway / Cognito หลังวัด Performance
bash infra/smoke-test.sh "$STACK"
```

สคริปต์ตรวจสอบจำนวนข้อมูลและความพร้อมของ GSI ก่อนวัด และบันทึก CSV/JSON ใน `infra/out/v6/` เก็บผลที่ผ่านการตรวจข้อมูลลับแล้วไว้ใน `docs/v6/` หากใช้ Stack เดิมที่มีข้อมูลจาก Real Submission Test ให้เลือก Stack ทดสอบใหม่แทนเพื่อควบคุม dataset อย่าเขียนทับผลหลักฐานเดิมโดยไม่สำรอง

Local Model ใน [local-model-results.json](docs/v6/local-model-results.json) เป็นผลแบบจำลองจำนวน records ที่อ่าน ไม่ใช่ผลวัด AWS ที่ขนาด 100 หรือ 10,000 claims

### 9. Limitations & Rollback

- GSI ใช้ Eventual Consistency ทั้ง Index เดิมและใหม่ ดังนั้นการตรวจคำขอซ้ำ/ชั่วโมงรวมยังไม่รับประกันความถูกต้องแบบ atomic เมื่อยื่นพร้อมกันหลาย Request หรือก่อน GSI propagation หากต้องการ strict guarantee ควรเพิ่ม transactional uniqueness/hour guard ในอนาคต
- Benchmark วัด workload สังเคราะห์แบบ sequential ที่ขนาด 1,000 claims, 50 warm samples ต่อโหมด ไม่ใช่ load test แบบ concurrent, cold-start benchmark หรือการวัดทุก API และไม่ได้สลับลำดับการทดลองหลายรอบ
- ผลประหยัดเป็นการประมาณจากหน่วยทรัพยากรที่วัดได้ ไม่ใช่การรับประกันค่าใช้จ่ายทั้งระบบ
- Rollback เบื้องต้น: เปลี่ยนเฉพาะ `VALIDATION_MODE` กลับเป็น `baseline` โดยรักษา Environment Variables อื่นทั้งหมด ไม่ต้องลบ GSI; หากต้องย้อนโค้ดทั้งหมดให้ใช้ Lambda ZIP/configuration ที่สำรองไว้ก่อน V6 ตามขั้นตอนควบคุมการเปลี่ยนแปลง ไม่ควรนำไฟล์ Backup หรือ credentials ขึ้น GitHub

### 10. Source Code & Evidence

| Path | Description |
| --- | --- |
| [`backend/index.mjs`](backend/index.mjs) | เชื่อม Validation Reader กับ saveClaim |
| [`backend/claim-validation.mjs`](backend/claim-validation.mjs) | GSI query, request-local reuse, predicates และ metrics |
| [`backend/test/`](backend/test/) | Unit tests |
| [`infra/template.yaml`](infra/template.yaml), [`infra/deploy.sh`](infra/deploy.sh) | IaC สำหรับ GSI และ ValidationMode |
| [`infra/v6/benchmark.py`](infra/v6/benchmark.py) | Seed, correctness checks, benchmark และ comparison |
| [`infra/v6/local-model.mjs`](infra/v6/local-model.mjs) | Local model |
| [`docs/adr/ADR-006-claim-validation-index.md`](docs/adr/ADR-006-claim-validation-index.md) | Architecture Decision Record |
| [`docs/v6/`](docs/v6/) | ผลการทดลองและ Deployment/Production Evidence |

**V6 Status:** Implemented, tested on AWS Learner Lab, deployed to the main system and pushed to GitHub. ระบบหลักเปิดใช้งาน `optimized` แล้วตามผลตรวจสอบที่บันทึกไว้
