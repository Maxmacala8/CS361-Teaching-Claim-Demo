#!/usr/bin/env bash
# ตรวจว่า stack ที่เพิ่ง deploy ใช้งานได้จริง ครอบคลุม public route, JWT, การเขียน, ประวัติ, BOLA
# ใช้:  bash infra/smoke-test.sh [ชื่อ-stack]
# สร้างผู้ใช้ทดสอบชั่วคราว 2 คน แล้วลบทิ้งตอนจบ (ต้องเปิด EnablePasswordAuth=true)
set -uo pipefail
STACK="${1:-claim-v5-test}"
REGION="${AWS_REGION:-us-east-1}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"; mkdir -p infra/logs
LOG="infra/logs/smoke-${STACK}-$(date -u +%Y%m%dT%H%M%SZ).log"
exec > >(tee -a "$LOG") 2>&1

out() { aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" \
          --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
API=$(out ApiUrl); POOL=$(out UserPoolId); CLIENT=$(out UserPoolClientId)
echo "== smoke test stack=$STACK api=$API"
PASS=0; FAIL=0
check() {  # $1=ชื่อ $2=ที่คาด $3=ที่ได้
  if [[ "$3" == "$2" ]]; then echo "PASS  $1 ($3)"; PASS=$((PASS+1)); else echo "FAIL  $1 (คาด $2 ได้ $3)"; FAIL=$((FAIL+1)); fi
}
code() { curl -s -o /tmp/smoke-body -w '%{http_code}' "$@"; }

PW="Sm0ke!$(python3 -c 'import secrets;print(secrets.token_urlsafe(12))')"
SUFFIX=$(date +%s)
mkuser() {  # $1=username → พิมพ์ ID token
  aws cognito-idp admin-create-user --region "$REGION" --user-pool-id "$POOL" --username "$1" \
    --user-attributes Name=email,Value="$1@example.com" Name=email_verified,Value=true Name=name,Value="Smoke $1" \
    --message-action SUPPRESS >/dev/null
  aws cognito-idp admin-set-user-password --region "$REGION" --user-pool-id "$POOL" --username "$1" --password "$PW" --permanent
  aws cognito-idp admin-add-user-to-group --region "$REGION" --user-pool-id "$POOL" --username "$1" --group-name Teacher
  aws cognito-idp initiate-auth --region "$REGION" --client-id "$CLIENT" --auth-flow USER_PASSWORD_AUTH \
    --auth-parameters USERNAME="$1",PASSWORD="$PW" --query AuthenticationResult.IdToken --output text
}
U1="smoke-a-$SUFFIX"; U2="smoke-b-$SUFFIX"
cleanup() {
  for u in "$U1" "$U2"; do aws cognito-idp admin-delete-user --region "$REGION" --user-pool-id "$POOL" --username "$u" 2>/dev/null; done
  rm -f /tmp/smoke-body
}
trap cleanup EXIT

# 1) public
check "GET /types (public)" 200 "$(code "$API/types")"
check "/types มี 3 ประเภท" 3 "$(python3 -c 'import json;print(len(json.load(open("/tmp/smoke-body"))))' 2>/dev/null)"
check "GET /terms (public)" 200 "$(code "$API/terms")"
# 2) ไม่มี token ต้องถูกปฏิเสธที่ API Gateway
check "GET /claims ไม่มี token" 401 "$(code "$API/claims")"
check "GET /claims token ปลอม" 401 "$(code -H 'Authorization: Bearer abc.def.ghi' "$API/claims")"
# 3) ผู้ใช้จริง
T1=$(mkuser "$U1"); T2=$(mkuser "$U2")
[[ "$T1" == ey* && "$T2" == ey* ]] && check "ล็อกอิน Cognito ได้ token" ok ok || check "ล็อกอิน Cognito ได้ token" ok fail
check "GET /claims มี token" 200 "$(code -H "Authorization: Bearer $T1" "$API/claims")"
BODY='{"status":"DRAFT","typeId":"T-UG","course":"CS361","term":"1/2569","date":"2026-07-01","hours":2}'
check "POST /claims บันทึกร่าง" 201 "$(code -X POST -H "Authorization: Bearer $T1" -H 'Content-Type: application/json' -d "$BODY" "$API/claims")"
CID=$(python3 -c 'import json;print(json.load(open("/tmp/smoke-body")).get("claimId",""))' 2>/dev/null)
check "คำนวณยอดฝั่ง server (2 ชม. x 400)" 800 "$(python3 -c 'import json;print(int(json.load(open("/tmp/smoke-body")).get("amount",0)))' 2>/dev/null)"
check "GET history ของเจ้าของ" 200 "$(code -H "Authorization: Bearer $T1" "$API/claims/$CID/history")"
check "BOLA: คนอื่นดู history ไม่ได้" 404 "$(code -H "Authorization: Bearer $T2" "$API/claims/$CID/history")"
check "BOLA: คนอื่นลบไม่ได้" 404 "$(code -X DELETE -H "Authorization: Bearer $T2" -H 'Content-Type: application/json' -d "{\"claimId\":\"$CID\"}" "$API/claims")"
check "เจ้าของลบร่างได้" 200 "$(code -X DELETE -H "Authorization: Bearer $T1" -H 'Content-Type: application/json' -d "{\"claimId\":\"$CID\"}" "$API/claims")"

echo "== ผล: PASS $PASS / FAIL $FAIL   log: $LOG"
[[ $FAIL -eq 0 ]]
