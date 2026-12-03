# Evidence Index — ระบบเบิกค่าตอบแทนการสอน (Teaching Compensation Claim System)

- **กลุ่ม:** G650-13
- **รายวิชา:** CS361 Cloud-Based Software Architecting (ภาคเรียนที่ 1/2569)
- **Git Repository:** https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo
- **Working System (Frontend):** https://maxmacala8.github.io/CS361-Teaching-Claim-Demo/Frontend/index.html

> **หมายเหตุสำหรับผู้ตรวจ:** ตารางด้านล่างนี้รวบรวมลิงก์ตรงไปยังหลักฐานใน Repository เพื่อใช้อ้างอิงร่วมกับรหัส `[E01]` – `[E12]` ในเอกสาร Final Report (PDF) โดยรายการใดที่ยังอยู่ระหว่างรันทดสอบหรืออัปเดต path ล่าสุด ได้ระบุหมายเหตุไว้อย่างชัดเจน

---

## ตารางรายการหลักฐาน (Evidence Index)

| Evidence ID | รายละเอียดหลักฐาน | ตำแหน่ง / ลิงก์ตรงใน Repository | หัวข้อในรายงาน | สถานะ |
| :--- | :--- | :--- | :--- | :--- |
| **[E01]** | แผนภาพสถาปัตยกรรมระบบ V1 – V4 | [`Document/`](https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo/tree/main/Document) *(ตรวจสอบโฟลเดอร์ `v1` – `v4`)* | หัวข้อ 2, 3 | พร้อมตรวจ |
| **[E02]** | ผล Load Test เบื้องต้น (Locust 90 requests ไม่มี error, CloudWatch ไม่พบ throttling) | [`docs/v6`](https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo/tree/main/docs/v6))* | หัวข้อ 3.1, 5.1 | รอใส่ path ภาพ |
| **[E03]** | การจัดการ Transaction (`TransactWriteItems` + `ConditionExpression`) และแก้บั๊กการอ่านข้อมูลเกิน 1 MB (Pagination) | [`backend/index.mjs`](https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo/blob/main/backend/index.mjs) | หัวข้อ 3.2 (D4), 6.3 | พร้อมตรวจ |
| **[E04]** | Infrastructure as Code (SAM Template), สคริปต์ Deploy/Test และ ADR-005 | [`infra/`](https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo/tree/main/infra) และ [`docs/adr/`](https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo/tree/main/docs/adr) | หัวข้อ 3.2 (D5), 4.1 | พร้อมตรวจ |
| **[E05]** | หลักฐานการสร้าง Stack ใหม่ `claim-v5-test` สำเร็จภายใน 82 วินาที (Deployment Log & PR #11) | [`infra/logs/deploy-claim-v5-test-20261128T165024Z.log`](https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo/blob/main/infra/logs/deploy-claim-v5-test-20261128T165024Z.log) / [PR #11](https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo/pull/11) | หัวข้อ 4.3 | พร้อมตรวจ |
| **[E06]** | ผล Smoke Test ผ่าน 13/13 กรณี รวมถึงการตรวจสิทธิ์ JWT (401) และ BOLA (404) | [`infra/logs/smoke-claim-v5-test-20261128T165250Z.log`](https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo/blob/main/infra/logs/smoke-claim-v5-test-20261128T165250Z.log) / [PR #11](https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo/pull/11) | หัวข้อ 4.3, 6.1 | พร้อมตรวจ |
| **[E07]** | หลักฐานการ Deploy ซ้ำ (Update Stack เดิม) ใน 57 วินาที + Smoke Test 13/13 + ตรวจ route `/me/profile` | [PR #13](https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo/pull/13) | หัวข้อ 4.4, 6.1 | พร้อมตรวจ |
| **[E08]** | ผลการทดสอบ `/me/profile` และความมั่นคงปลอดภัยกับ API จริง 10 กรณี (XSS, ป้องกันปลอมชื่อใน body, ปกปิดเลขบัญชี) | [PR #13](https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo/pull/13) | หัวข้อ 6.1 | พร้อมตรวจ |
| **[E09]** | หลักฐานการอัปเดตระบบหลัก: สำรองโค้ด Lambda เดิม, เพิ่ม 2 routes และทดสอบ 401/200 | [ภาพหน้าจอ CloudShell (29 พ.ย. 2569)และหลักฐานอื่นๆที่เกี่ยวข้อง](https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo/tree/main/docs/Evidence%20pic/router) | หัวข้อ 6.1, 6.3 | รอใส่ลิงก์ภาพ |
| **[E10]** | ประวัติการทำงานร่วมกันผ่าน Git Workflow (Issues #1–#13, PR #11, PR #13 และ Commit History) | [Issues](https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo/issues) / [Pull Requests](https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo/pulls) / [Commits](https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo/commits/main) | หัวข้อ 7.1 | พร้อมตรวจ |
| **[E11]** | การปรับปรุง UI ตาม User Feedback และเปิดใช้งานบนระบบจริง (GitHub Pages) | [Frontend Live Site](https://maxmacala8.github.io/CS361-Teaching-Claim-Demo/Frontend/index.html) / [PR #13](https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo/pull/13) | หัวข้อ 7.2 | พร้อมตรวจ |
| **[E12]** | ผลการวัด Performance & Cost (V6 Baseline vs After `owner-index`) | [`infra/logs/v6/`](https://github.com/Maxmacala8/CS361-Teaching-Claim-Demo/blob/main/README-V6.md) | หัวข้อ 5.2, 5.4 | อัปเดตผลทดสอบจริง |

---

## สรุปหมวดหมู่หลักฐานตามโครงสร้างการประเมิน

1. **Architecture & Decisions (`[E01]`, `[E03]`, `[E04]`)**
   - แผนภาพสถาปัตยกรรมตั้งแต่อดีตถึงปัจจุบัน (`Document/`), ไฟล์ตัดสินใจเชิงสถาปัตยกรรม (`docs/adr/`) และโค้ดจัดการ Transaction ใน `backend/index.mjs`
2. **V5 Infrastructure & Deployment Automation (`[E04]`, `[E05]`, `[E06]`, `[E07]`)**
   - เทมเพลต SAM และสคริปต์อัตโนมัติ (`infra/`), บันทึกการสร้าง Stack ใหม่และการอัปเดตซ้ำ (`infra/logs/`) พร้อมผล Smoke Test
3. **V6 Performance & Cost (`[E02]`, `[E12]`)**
   - สคริปต์จำลองภาระงาน (`perf/`) และบันทึกผลเปรียบเทียบ Baseline vs After (`infra/logs/v6/`)
4. **Quality, Security & Engineering Process (`[E06]`, `[E07]`, `[E08]`, `[E09]`, `[E10]`, `[E11]`)**
   - ผลทดสอบ End-to-End และ Access Control ใน PR #11 / PR #13 รวมถึงประวัติ Issues และ Pull Requests บน GitHub
