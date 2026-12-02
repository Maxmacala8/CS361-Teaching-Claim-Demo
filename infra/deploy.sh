#!/usr/bin/env bash
# สร้าง/อัปเดตระบบทั้งชุดจาก template.yaml แล้ว seed ข้อมูลอ้างอิง
# ใช้:  bash infra/deploy.sh [ชื่อ-stack]        (ค่าเริ่มต้น claim-v5-test)
# ตัวแปรเสริม: ALLOWED_ORIGINS="https://a.com,http://localhost:5500"  CALLBACK_URLS="..."  PASSWORD_AUTH=false
set -euo pipefail
STACK="${1:-claim-v5-test}"
REGION="${AWS_REGION:-us-east-1}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
mkdir -p infra/logs infra/out
LOG="infra/logs/deploy-${STACK}-$(date -u +%Y%m%dT%H%M%SZ).log"
exec > >(tee -a "$LOG") 2>&1

[[ "$STACK" =~ ^[a-z][a-z0-9-]{2,30}$ ]] || { echo "ชื่อ stack ต้องเป็น a-z 0-9 - (ใช้เป็นชื่อ S3/Cognito domain)"; exit 1; }
START=$(date +%s)
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
ROLE_ARN="arn:aws:iam::${ACCOUNT}:role/LabRole"
ART_BUCKET="cs361-iac-artifacts-${ACCOUNT}"
echo "== deploy stack=$STACK region=$REGION account=$ACCOUNT commit=$(git rev-parse --short HEAD 2>/dev/null || echo n/a)"

# 1) bucket เก็บไฟล์ zip ของ Lambda ที่ CloudFormation ดึงไปใช้
aws s3api head-bucket --bucket "$ART_BUCKET" 2>/dev/null || aws s3 mb "s3://$ART_BUCKET" --region "$REGION"

# 2) package (zip backend/ ขึ้น S3) แล้ว deploy
aws cloudformation package --region "$REGION" \
  --template-file infra/template.yaml --s3-bucket "$ART_BUCKET" --s3-prefix "$STACK" \
  --output-template-file infra/out/packaged.yaml

PARAMS=("LabRoleArn=$ROLE_ARN")
[[ -n "${VALIDATION_MODE:-}" ]] && PARAMS+=("ValidationMode=$VALIDATION_MODE")
[[ -n "${ALLOWED_ORIGINS:-}" ]] && PARAMS+=("AllowedOrigins=$ALLOWED_ORIGINS")
[[ -n "${CALLBACK_URLS:-}" ]] && PARAMS+=("CallbackUrls=$CALLBACK_URLS")
[[ -n "${PASSWORD_AUTH:-}" ]] && PARAMS+=("EnablePasswordAuth=$PASSWORD_AUTH")

aws cloudformation deploy --region "$REGION" \
  --template-file infra/out/packaged.yaml --stack-name "$STACK" \
  --capabilities CAPABILITY_IAM CAPABILITY_AUTO_EXPAND \
  --parameter-overrides "${PARAMS[@]}" \
  --tags Project=cs361-g13 Stack="$STACK" \
  --no-fail-on-empty-changeset

out() { aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" \
          --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }

# 3) seed ข้อมูลอ้างอิง (เขียนทับด้วย key เดิม รันซ้ำได้ไม่เกิดข้อมูลซ้ำ)
seed() {  # $1=ตาราง $2=ไฟล์ json
  python3 - "$1" "$2" > infra/out/seed-request.json <<'PY'
import json, sys
def av(v):
    if isinstance(v, bool): return {"BOOL": v}
    if isinstance(v, (int, float)): return {"N": str(v)}
    if isinstance(v, list): return {"L": [av(x) for x in v]}
    if isinstance(v, dict): return {"M": {k: av(x) for k, x in v.items()}}
    return {"S": str(v)}
table, path = sys.argv[1], sys.argv[2]
items = json.load(open(path, encoding="utf-8"))
print(json.dumps({table: [{"PutRequest": {"Item": {k: av(x) for k, x in it.items()}}} for it in items]}, ensure_ascii=False))
PY
  aws dynamodb batch-write-item --region "$REGION" --request-items file://infra/out/seed-request.json --output text >/dev/null
  echo "seed $1: $(python3 -c "import json;print(len(json.load(open('$2'))))") items"
}
seed "$(out TypesTableName)" infra/seed/compensation-types.json
seed "$(out TermsTableName)" infra/seed/terms.json

# 4) สร้าง config ของหน้าเว็บจาก output (ไม่ต้องคัดลอกค่าเอง)
CFG="infra/out/config-${STACK}.js"
cat > "$CFG" <<JS
// สร้างอัตโนมัติโดย infra/deploy.sh (stack: ${STACK}) - อย่าแก้ด้วยมือ
window.APP_CONFIG = {
  apiBase: "$(out ApiUrl)",
  cognitoDomain: "$(out CognitoDomain)",
  clientId: "$(out UserPoolClientId)",
};
JS
echo "== config หน้าเว็บ: $CFG (คัดลอกไป Frontend/js/config.js ถ้าต้องการให้เว็บชี้มาที่ stack นี้)"
cat "$CFG"

echo "== outputs"
aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" --query "Stacks[0].Outputs" --output table
echo "== เสร็จใน $(( $(date +%s) - START )) วินาที  log: $LOG"
