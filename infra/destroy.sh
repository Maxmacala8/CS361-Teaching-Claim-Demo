#!/usr/bin/env bash
# ลบ stack ทั้งชุด (ข้อมูลในตารางและไฟล์ใน bucket ของ stack นี้หายทั้งหมด)
# ใช้:  bash infra/destroy.sh claim-v5-test
set -euo pipefail
STACK="${1:?ระบุชื่อ stack เช่น claim-v5-test}"
REGION="${AWS_REGION:-us-east-1}"
[[ "$STACK" == "claim-prod" && "${FORCE:-}" != "yes" ]] && { echo "ไม่ลบ claim-prod เว้นแต่ตั้ง FORCE=yes"; exit 1; }
read -r -p "พิมพ์ชื่อ stack ($STACK) เพื่อยืนยันการลบ: " ans
[[ "$ans" == "$STACK" ]] || { echo "ยกเลิก"; exit 1; }
BUCKET=$(aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" \
  --query "Stacks[0].Outputs[?OutputKey=='FilesBucketName'].OutputValue" --output text)
# CloudFormation ลบ bucket ที่ยังมีไฟล์ไม่ได้ จึงล้างก่อน
[[ -n "$BUCKET" && "$BUCKET" != "None" ]] && aws s3 rm "s3://$BUCKET" --recursive --region "$REGION" || true
aws cloudformation delete-stack --region "$REGION" --stack-name "$STACK"
echo "กำลังลบ $STACK ..."
aws cloudformation wait stack-delete-complete --region "$REGION" --stack-name "$STACK"
echo "ลบ $STACK เรียบร้อย"
