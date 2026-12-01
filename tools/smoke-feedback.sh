#!/usr/bin/env bash
# Manual smoke test for the suggestion box: challenge, correct answer, wrong
# answer, reused token and the rate limit. Usage: tools/smoke-feedback.sh [base]
set -u
BASE="${1:-http://127.0.0.1:3000}"

solve() {
  local body sum token
  body=$(curl -s "$BASE/api/feedback/challenge")
  token=$(printf '%s' "$body" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).token))')
  # The question is "a + b" or "a − b" (a real minus sign), so let node do the arithmetic.
  sum=$(printf '%s' "$body" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const[a,op,b]=JSON.parse(s).question.split(" ");console.log(op==="+"?+a + +b:+a - +b)})')
  echo "$token $sum"
}

post() { # token answer message ip
  curl -s -o /tmp/fb.out -w '%{http_code}' -X POST "$BASE/api/feedback" \
    -H 'Content-Type: application/json' -H "X-Forwarded-For: ${4:-10.9.9.9}" \
    -d "{\"message\":\"$3\",\"captchaToken\":\"$1\",\"captchaAnswer\":\"$2\"}"
  echo " $(cat /tmp/fb.out)"
}

read -r TOKEN ANSWER < <(solve)
echo "correct answer : $(post "$TOKEN" "$ANSWER" 'Smoke test: captcha solved correctly.')"
echo "reused token   : $(post "$TOKEN" "$ANSWER" 'Smoke test: reused token should fail.')"
read -r TOKEN ANSWER < <(solve)
echo "wrong answer   : $(post "$TOKEN" $(( ANSWER + 1 )) 'Smoke test: wrong captcha answer.')"
echo "no captcha     : $(curl -s -o /tmp/fb.out -w '%{http_code}' -X POST "$BASE/api/feedback" -H 'Content-Type: application/json' -d '{"message":"Smoke test: no captcha at all."}'; echo " $(cat /tmp/fb.out)")"

for i in 1 2 3 4 5 6; do
  read -r TOKEN ANSWER < <(solve)
  echo "burst $i        : $(post "$TOKEN" "$ANSWER" "Smoke test burst $i." 10.8.8.8)"
done
