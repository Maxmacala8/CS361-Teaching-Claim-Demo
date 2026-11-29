# ADR-005: ใช้ AWS SAM (CloudFormation) เป็นเครื่องมือ Infrastructure as Code

- สถานะ: Accepted
- วันที่: (ใส่วันที่ merge)
- ผู้เกี่ยวข้อง: กลุ่ม 13

## บริบท
ระบบ V1–V4 สร้างด้วยมือผ่าน AWS Console ทำให้สร้างซ้ำไม่ได้ ไม่รู้ว่าค่าไหนถูกเปลี่ยนเมื่อไหร่
และถ้า Learner Lab ถูก reset ต้องตั้งใหม่ทั้งหมด ข้อจำกัดของ Learner Lab คือสร้าง IAM role เองไม่ได้ ต้องใช้ `LabRole`

## ตัวเลือก
| ตัวเลือก | ข้อดี | ข้อเสีย |
|---|---|---|
| AWS SAM / CloudFormation | มีใน CloudShell อยู่แล้ว, state อยู่ฝั่ง AWS, ย่อ Lambda + HTTP API ได้สั้น | YAML ยาว, error อ่านยากกว่า |
| Terraform | ใช้ได้หลาย cloud | ต้องติดตั้งเอง, ต้องเก็บ state file เอง (เสี่ยงหายเมื่อ lab reset) |
| AWS CDK | เขียนเป็นโค้ด | `cdk bootstrap` สร้าง IAM role ซึ่ง Learner Lab ไม่อนุญาต |

## การตัดสินใจ
ใช้ SAM template ไฟล์เดียว (`infra/template.yaml`) deploy ด้วย `aws cloudformation package/deploy` จาก CloudShell
ทุก resource ตั้งชื่อนำหน้าด้วยชื่อ stack และส่ง ARN ของ LabRole เป็นพารามิเตอร์

## ผลที่ตามมา
- สร้างระบบใหม่ทั้งชุดได้ด้วย `bash infra/deploy.sh <stack>` และลบได้ด้วย `infra/destroy.sh`
- deploy ซ้ำหลายชุด (test / prod) ในบัญชีเดียวได้ไม่ชนกัน
- ระบบเดิมที่สร้างด้วยมือยังไม่ถูก import เข้า stack (ดูหัวข้อ Future work)
- การเปลี่ยน infra ต้องผ่าน PR แทนการกดใน Console
