#!/usr/bin/env bash
#
# GoVia end-to-end HTTP smoke test.
#
# Requires: curl, jq, a running backend, PostgreSQL and Redis, and seeded demo data.
# This script books and completes one real ride and pays for it, so it adds demonstration
# history to the database. It leaves the driver offline on exit.
#
# Usage:
#   ./scripts/smoke-test.sh
#   API=http://localhost:8000/api/v1 DRIVER_EMAIL=driver2@govia.demo ./scripts/smoke-test.sh
#
set -euo pipefail

API="${API:-http://localhost:8000/api/v1}"
ROOT="${ROOT:-http://localhost:8000}"
PASSWORD="${PASSWORD:-Govia@123}"
RIDER_EMAIL="${RIDER_EMAIL:-rider1@govia.demo}"
DRIVER_EMAIL="${DRIVER_EMAIL:-driver1@govia.demo}"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@govia.demo}"

for dependency in curl jq; do
  command -v "$dependency" >/dev/null 2>&1 || {
    echo "Missing dependency: $dependency" >&2
    exit 1
  }
done

fail() { echo "FAIL: $*" >&2; exit 1; }
step() { printf '\n== %s ==\n' "$*"; }
ok() { printf 'ok  %s\n' "$*"; }

request() {
  local method=$1 path=$2 token=${3:-} body=${4:-} idem=${5:-}
  local args=(-sS -X "$method" "$API$path" -H 'Content-Type: application/json')
  [ -n "$token" ] && args+=(-H "Authorization: Bearer $token")
  [ -n "$idem" ] && args+=(-H "Idempotency-Key: $idem")
  [ -n "$body" ] && args+=(-d "$body")
  curl "${args[@]}"
}

login() {
  local email=$1
  local response token
  response=$(request POST /auth/login "" "{\"email\":\"$email\",\"password\":\"$PASSWORD\"}")
  token=$(jq -r '.data.token // empty' <<<"$response")
  [ -n "$token" ] || fail "login failed for $email: $(jq -c '.error // .' <<<"$response")"
  printf '%s' "$token"
}

DRIVER_TOKEN=""
cleanup() {
  if [ -n "$DRIVER_TOKEN" ]; then
    request PATCH /drivers/me/availability "$DRIVER_TOKEN" '{"isOnline":false}' >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

TRIP='{
  "pickupName": "Chitkara University",
  "pickupLat": 30.5157,
  "pickupLng": 76.6592,
  "destinationName": "Elante Mall",
  "destinationLat": 30.7054,
  "destinationLng": 76.8010
}'

step "Health"
HEALTH=$(curl -sS "$ROOT/health")
[ "$(jq -r '.data.status' <<<"$HEALTH")" = "ok" ] || fail "health is not ok: $HEALTH"
ok "backend healthy"

step "API metadata"
META=$(request GET /meta)
[ "$(jq -r '.data.name' <<<"$META")" = "govia-backend" ] || fail "metadata missing: $META"
[ "$(jq -r '.data.apiVersion' <<<"$META")" = "v1" ] || fail "unexpected API version: $META"
ok "API metadata reports v$(jq -r '.data.apiVersion' <<<"$META")"

step "Login"
RIDER_TOKEN=$(login "$RIDER_EMAIL")
DRIVER_TOKEN=$(login "$DRIVER_EMAIL")
ADMIN_TOKEN=$(login "$ADMIN_EMAIL")
ok "rider, driver and admin authenticated"

step "Clear an existing active ride"
ACTIVE=$(request GET /rides/active "$RIDER_TOKEN" | jq -r '.data.ride.rideId // empty')
if [ -n "$ACTIVE" ]; then
  request POST "/rides/$ACTIVE/cancel" "$RIDER_TOKEN" '{"reason":"smoke test cleanup"}' >/dev/null
  ok "cancelled pre-existing ride #$ACTIVE"
else
  ok "no active ride"
fi

step "Quote"
QUOTE=$(request POST /quotes "$RIDER_TOKEN" "$TRIP")
QUOTE_TOTAL=$(jq -r '.data.fare.total // empty' <<<"$QUOTE")
[ -n "$QUOTE_TOTAL" ] || fail "quote failed: $(jq -c '.error // .' <<<"$QUOTE")"
ok "server-side quote ₹$QUOTE_TOTAL"

step "Driver online and location"
request PATCH /drivers/me/availability "$DRIVER_TOKEN" '{"isOnline":true}' >/dev/null
LOCATION=$(request POST /drivers/me/location "$DRIVER_TOKEN" '{"latitude":30.7206,"longitude":76.7029}')
[ "$(jq -r '.data.location.ttlSeconds' <<<"$LOCATION")" -gt 0 ] || fail "location TTL missing"
ok "location stored with $(jq -r '.data.location.ttlSeconds' <<<"$LOCATION")s TTL"

step "Book idempotently"
BOOKING_KEY="smoke-$(date +%s)"
BOOK=$(request POST /rides "$RIDER_TOKEN" "$TRIP" "$BOOKING_KEY")
RIDE_ID=$(jq -r '.data.ride.rideId // empty' <<<"$BOOK")
[ -n "$RIDE_ID" ] || fail "booking failed: $(jq -c '.error // .' <<<"$BOOK")"
ok "ride #$RIDE_ID requested"

REPLAY=$(request POST /rides "$RIDER_TOKEN" "$TRIP" "$BOOKING_KEY")
[ "$(jq -r '.data.replayed' <<<"$REPLAY")" = "true" ] || fail "replay did not report replayed:true"
[ "$(jq -r '.data.ride.rideId' <<<"$REPLAY")" = "$RIDE_ID" ] || fail "replay returned a different ride"
ok "replay returned the same ride"

step "Wait for offer"
OFFER_ID=""
for _ in $(seq 1 40); do
  OFFER_ID=$(request GET /drivers/me/offers "$DRIVER_TOKEN" \
    | jq -r --argjson ride "$RIDE_ID" '.data.offers[]? | select(.rideId == $ride) | .offerId' \
    | head -1)
  [ -n "$OFFER_ID" ] && break
  sleep 0.5
done
[ -n "$OFFER_ID" ] || fail "no offer appeared within 20 seconds"
ok "offer #$OFFER_ID received"

step "Accept and complete"
ACCEPT=$(request POST "/offers/$OFFER_ID/accept" "$DRIVER_TOKEN")
[ "$(jq -r '.data.ride.status' <<<"$ACCEPT")" = "ASSIGNED" ] || fail "accept failed: $(jq -c '.error // .' <<<"$ACCEPT")"
ok "ride assigned"

for status in ARRIVED IN_PROGRESS COMPLETED; do
  RESULT=$(request PATCH "/rides/$RIDE_ID/status" "$DRIVER_TOKEN" "{\"status\":\"$status\"}")
  [ "$(jq -r '.data.ride.status' <<<"$RESULT")" = "$status" ] || fail "transition to $status failed: $(jq -c '.error // .' <<<"$RESULT")"
  ok "status $status"
done

step "Payment and signed webhook"
PAYMENT=$(request POST "/rides/$RIDE_ID/payment" "$RIDER_TOKEN" '{"method":"UPI"}')
PAYMENT_STATUS=$(jq -r '.data.payment.status' <<<"$PAYMENT")
[ "$PAYMENT_STATUS" = "PENDING" ] || fail "payment was not pending: $(jq -c '.error // .' <<<"$PAYMENT")"
CALLBACK=$(jq -c '.data.simulatedProvider.callback.body' <<<"$PAYMENT")
SIGNATURE=$(jq -r '.data.simulatedProvider.callback.signature' <<<"$PAYMENT")
ok "signed callback generated"

WEBHOOK=$(curl -sS -X POST "$API/payments/webhook" \
  -H 'Content-Type: application/json' \
  -H "x-govia-signature: $SIGNATURE" \
  -d "$CALLBACK")
[ "$(jq -r '.data.payment.status' <<<"$WEBHOOK")" = "SUCCESS" ] || fail "webhook failed: $(jq -c '.error // .' <<<"$WEBHOOK")"
[ "$(jq -r '.data.applied' <<<"$WEBHOOK")" = "true" ] || fail "webhook did not apply"
ok "payment SUCCESS"

DUPLICATE=$(curl -sS -X POST "$API/payments/webhook" \
  -H 'Content-Type: application/json' \
  -H "x-govia-signature: $SIGNATURE" \
  -d "$CALLBACK")
[ "$(jq -r '.data.duplicate' <<<"$DUPLICATE")" = "true" ] || fail "duplicate callback was not detected"
ok "duplicate callback acknowledged without change"

step "Admin CSV export"
EXPORT_HEADER=$(curl -sS -D - -o /dev/null "$API/admin/rides/export.csv" \
  -H "Authorization: Bearer $ADMIN_TOKEN" | tr -d '\r')
grep -qi '^content-type: text/csv' <<<"$EXPORT_HEADER" || fail "ride export is not CSV"
grep -qi '^content-disposition: attachment;' <<<"$EXPORT_HEADER" || fail "ride export is not an attachment"
EXPORT_ROWS=$(awk 'tolower($1) == "x-export-rows:" { print $2 }' <<<"$EXPORT_HEADER")
[ -n "$EXPORT_ROWS" ] && [ "$EXPORT_ROWS" -ge 1 ] || fail "ride export reported no rows"
ok "admin exported $EXPORT_ROWS rides as CSV"

step "Final read"
FINAL=$(request GET "/rides/$RIDE_ID" "$RIDER_TOKEN")
[ "$(jq -r '.data.ride.status' <<<"$FINAL")" = "COMPLETED" ] || fail "final ride status is not COMPLETED"
[ "$(jq -r '.data.ride.payment.status' <<<"$FINAL")" = "SUCCESS" ] || fail "final payment status is not SUCCESS"
ok "ride #$RIDE_ID completed and paid"

printf '\nSmoke test passed: ride #%s, payment successful, replay protected.\n' "$RIDE_ID"
