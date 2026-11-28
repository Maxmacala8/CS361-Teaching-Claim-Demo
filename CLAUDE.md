# บริบทโปรเจกต์ (อ่านก่อนแก้โค้ด)

## ระบบ
CS361 กลุ่ม G650-13: ระบบเบิกค่าตอบแทนการสอน (Teaching Compensation Claim System)
Serverless บน AWS Academy Learner Lab (us-east-1)
- Frontend: HTML/CSS/JS ล้วน ไม่มี build step โฮสต์บน GitHub Pages
- Auth: Cognito Hosted UI แบบ Authorization code + PKCE (ไม่มี client secret)
- API: API Gateway HTTP API + JWT authorizer → Lambda ตัวเดียว (Node.js 24, ESM, AWS SDK v3)
- Data: DynamoDB on-demand (Claims มี GSI term-index, ClaimHistory PK claimId SK at,
  CompensationTypes, Terms, BankAccounts PK userSub, Courses, AssistantHours), S3 private + presigned URL
- IaC: AWS SAM ใน infra/template.yaml deploy ผ่าน CloudShell ด้วย infra/deploy.sh

## โครงสร้าง
- Frontend/index.html, css/index.css
- Frontend/js/config.js  ค่า apiBase, cognitoDomain, clientId (ห้ามเขียนค่าเหล่านี้ตายตัวในไฟล์อื่น)
- Frontend/js/auth.js    ล็อกอิน PKCE, id_token ใน sessionStorage, ส่งอีเวนต์ auth-ready หลัง DOMContentLoaded
- Frontend/js/app.js     ฟอร์มยื่นคำขอ, รายการคำขอ, อัปโหลดไฟล์, บัญชีรับเงิน
- Frontend/js/review.js  คิวตรวจของ Officer/Approver, ประวัติ
- Frontend/js/ui.js      dashboard (อ่านข้อมูลที่โหลดแล้วอย่างเดียว)
- backend/index.mjs      Lambda (route ด้วย event.rawPath)
- infra/                 template.yaml, deploy.sh, smoke-test.sh, destroy.sh, seed/, logs/
- perf/                  load test V6
- docs/adr/              ADR
- โฟลเดอร์ CS361-Teaching-Claim-Demo/ ที่ซ้อนอยู่ในรากเป็นสำเนาเก่า ห้ามอ่านหรือแก้

## Workflow และบทบาท (Cognito groups สะกดตรงตัว)
Teacher/TA ยื่น → Officer VERIFY/RETURN → Approver APPROVE/REJECT/RETURN → Administrators PAY
สถานะ: DRAFT, SUBMITTED, VERIFIED, APPROVED, PAID, RETURNED, REJECTED
แก้/ลบได้เฉพาะเจ้าของเมื่อสถานะเป็น DRAFT หรือ RETURNED, ผู้ตรวจกับผู้อนุมัติต้องเป็นคนละคน

## กฎที่ห้ามละเมิด
1. ตัวตนและบทบาทมาจาก JWT claims เท่านั้น (sub, cognito:groups ซึ่งส่งมาเป็นสตริง "[A B]") ห้ามเชื่อ role/owner/amount จาก body
2. ข้อมูลของคนอื่นต้องตอบ 404 (กัน BOLA)
3. ยอดเงินคำนวณที่ server: rate × hours
4. เปลี่ยนสถานะใช้ TransactWriteItems + ConditionExpression และเขียน ClaimHistory ใน transaction เดียวกัน
5. Scan/Query ต้องวนอ่านจนหมด LastEvaluatedKey
6. Frontend: ข้อความจากผู้ใช้ต้องผ่าน escapeHtml() ก่อนใส่ innerHTML, ห้ามเปลี่ยน id หรือ data-roles ที่ JS อ้างถึง
7. CORS ตั้งที่ API Gateway ที่เดียว
8. ใช้ LabRole เท่านั้น เลือกเฉพาะตัวเลือกฟรีหรือจ่ายตามใช้
9. repo เป็นสาธารณะ ห้าม commit รหัสผ่าน, token, test-accounts.csv, perf-accounts.csv
10. ห้ามแต่งผลทดสอบ ตัวเลข หรือ log ขึ้นเอง

## วิธีทำงาน
- แก้เฉพาะส่วนที่ขอ ไม่ refactor หรือจัดรูปแบบไฟล์ใหม่ทั้งไฟล์
- เสนอแผน (ไฟล์, ฟังก์ชัน, เหตุผล) ก่อนลงมือแก้
- เพิ่ม route ใหม่ต้องแก้ทั้ง backend/index.mjs และ Events ใน infra/template.yaml
- หลังแก้ backend ให้บอกวิธี deploy และรัน `bash infra/smoke-test.sh claim-v5-test`
- ตอบเป็นภาษาไทย
