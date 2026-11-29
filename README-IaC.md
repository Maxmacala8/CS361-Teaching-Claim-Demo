# V5: Infrastructure as Code (กลุ่ม 13)

สร้างระบบเบิกค่าตอบแทนการสอนทั้งชุดใหม่ได้จากโค้ด ไม่ต้องกดใน Console

## โครงสร้าง
```
backend/index.mjs              โค้ด Lambda claim-api (ตัวเดียวกับที่รันอยู่จริง)
infra/template.yaml            AWS SAM: Cognito, HTTP API + JWT, Lambda, DynamoDB 7 ตาราง, S3
infra/seed/*.json              ข้อมูลอ้างอิง: ประเภทค่าตอบแทน 3 ประเภท, ภาคการศึกษา 3 ภาค
infra/deploy.sh                package + deploy + seed + สร้าง config หน้าเว็บ
infra/smoke-test.sh            ทดสอบ 13 ข้อหลัง deploy (public, 401, เขียน, ประวัติ, BOLA)
infra/destroy.sh               ลบ stack ทั้งชุด
infra/logs/                    log ของการ deploy/test (หลักฐาน)
Frontend/js/config.js          ค่าเชื่อมต่อของหน้าเว็บ แยกออกจากโค้ด
docs/adr/ADR-005-*.md          เหตุผลที่เลือก SAM
```

## สิ่งที่ template สร้าง
| ส่วน | Resource |
|---|---|
| ผู้ใช้ | Cognito User Pool, Hosted UI domain, App client `claim-web` (code + PKCE), 7 groups |
| API | HTTP API + JWT authorizer, 17 routes (public แค่ `GET /types`, `GET /terms`), CORS |
| โค้ด | Lambda `<stack>-claim-api` (Node.js 24, LabRole), log เก็บ 14 วัน |
| ข้อมูล | DynamoDB on-demand: Claims (GSI term-index), ClaimHistory, CompensationTypes, Terms, BankAccounts, Courses, AssistantHours |
| ไฟล์ | S3 private + เข้ารหัส + CORS, เข้าถึงผ่าน presigned URL |

## วิธีสร้างระบบใหม่ (CloudShell, us-east-1)
```bash
git clone https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo.git
cd CS361-Teaching-Claim-Demo && git checkout v5-iac
bash infra/deploy.sh claim-v5-test        # ~3-5 นาที
bash infra/smoke-test.sh claim-v5-test    # ต้องได้ FAIL 0
```
ตัวเลือก: `ALLOWED_ORIGINS="https://maxmacala8.github.io" bash infra/deploy.sh claim-v5-test`

## ลบทิ้ง
```bash
bash infra/destroy.sh claim-v5-test
```

## ให้หน้าเว็บใช้ stack ใหม่
คัดลอก `infra/out/config-<stack>.js` ไปทับ `Frontend/js/config.js`
และเพิ่ม URL หน้าเว็บใน `CallbackUrls` ถ้ายังไม่มี

## ข้อจำกัดที่รู้
- Learner Lab สร้าง IAM role ไม่ได้ Lambda จึงใช้ `LabRole` ที่มีสิทธิ์กว้างกว่าที่จำเป็น (least privilege ทำได้ไม่เต็มที่)
- ระบบหลักเดิม (`claim-api`, API `6n0mb8bvze`) สร้างด้วยมือ ยังไม่ได้ย้ายเข้า stack
- route `GET/POST /bank-profile` และตาราง `InstructorBankProfiles` ในระบบเดิมไม่ได้อยู่ใน template เพราะ Lambda `claim-api` ไม่ได้รองรับ และเป็น route ที่ไม่ต้องล็อกอิน (ใช้ `/me/bank` ที่ต้องมี JWT แทน)
- ผู้ใช้ Cognito ไม่ได้ถูกสร้างจาก template ต้องสร้างเองหรือใช้สคริปต์ seed
