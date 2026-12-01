#!/bin/bash
# Deploys the relay to Render and the game to Vercel, wired together.
#
#   VERCEL_TOKEN=... RENDER_API_KEY=... bash tools/deploy.sh
#
# Both tokens need permission to create and deploy (not read-only). Run from harvard-sim/.
# The relay is created once and reused; the game is rebuilt with the relay's address baked in.
set -euo pipefail
: "${VERCEL_TOKEN:?set VERCEL_TOKEN}" "${RENDER_API_KEY:?set RENDER_API_KEY}"
REPO="${REPO:-https://github.com/pk-code-pk/sHUttl}"
BRANCH="${BRANCH:-$(git rev-parse --abbrev-ref HEAD)}"
NAME="${RELAY_NAME:-harvard-sim-relay}"
api() { curl -sS -H "Authorization: Bearer $RENDER_API_KEY" -H 'Accept: application/json' "$@"; }

existing=$(api "https://api.render.com/v1/services?name=$NAME&limit=1")
url=$(node -e 'const d=JSON.parse(process.argv[1]||"[]");const s=d[0]&&d[0].service;console.log(s&&s.serviceDetails&&s.serviceDetails.url||"")' "$existing")
if [ -z "$url" ]; then
  owner=$(api "https://api.render.com/v1/owners?limit=1" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s)[0].owner.id))')
  body=$(node -e 'console.log(JSON.stringify({type:"web_service",name:process.argv[1],ownerId:process.argv[2],repo:process.argv[3],branch:process.argv[4],rootDir:"harvard-sim/server",autoDeploy:"yes",serviceDetails:{runtime:"node",plan:"free",healthCheckPath:"/",envSpecificDetails:{buildCommand:"npm install",startCommand:"npm start"}}}))' "$NAME" "$owner" "$REPO" "$BRANCH")
  created=$(api -X POST -H 'Content-Type: application/json' -d "$body" https://api.render.com/v1/services)
  url=$(node -e 'const d=JSON.parse(process.argv[1]);const s=d.service||d;console.log(s.serviceDetails&&s.serviceDetails.url||"")' "$created")
  [ -n "$url" ] || { echo "Render did not return a service address:"; echo "$created"; exit 1; }
  echo "created relay: $url (first build takes a few minutes)"
fi
echo "relay: $url"
wss="wss://${url#https://}"
npx --yes vercel@latest deploy --prod --yes --token "$VERCEL_TOKEN" --build-env CAMPUS_SERVER="$wss" --env CAMPUS_SERVER="$wss"
