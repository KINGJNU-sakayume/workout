#!/bin/zsh
# 폰과 워치에 같은 빌드를 함께 설치한다. 폰에만 설치하면 iOS가 워치 앱이 없다고 보고 아무것도 보내지 않는다.
# Local.devices에 PHONE=과 WATCH=로 기기 번호를 적어 둔다. 커밋하지 않는다.
set -euo pipefail
cd "${0:A:h}"
source ./Local.devices
stamp=$(date +%Y%m%d%H%M)
built=DerivedData/Build/Products/Release-iphoneos/Workout.app
backup=~/Documents/workout-backups/$(date +%Y%m%d-%H%M%S)
data=(--domain-type appDataContainer --domain-identifier com.kingjnu.workout)

echo "빌드 $stamp"
xcodegen generate -q
xcodebuild -project Workout.xcodeproj -scheme Workout -configuration Release -destination 'generic/platform=iOS' \
  -derivedDataPath DerivedData -allowProvisioningUpdates CURRENT_PROJECT_VERSION=$stamp build -quiet

# 폰에 설치한 뒤 워치가 닿지 않으면 연동이 끊긴 채 남으므로 먼저 확인한다.
reach() { for _ in 1 2 3 4; do xcrun devicectl device info apps --timeout 20 --device $WATCH >/dev/null 2>&1 && return; sleep 5; done; return 1 }
reach || { echo "워치에 닿지 않아 폰에도 설치하지 않았다. 워치 잠금을 풀고 폰 가까이 둔다"; exit 1 }

echo "기록 백업 $backup"
mkdir -p $backup
xcrun devicectl device copy from --timeout 60 --device $PHONE $data --source "Library/Application Support/workout" --destination $backup/workout >/dev/null
[[ -s $backup/workout/state.json ]] || { echo "백업하지 못해 멈춘다"; exit 1 }

echo "설치"
xcrun devicectl device install app --timeout 120 --device $PHONE $built >/dev/null
for try in 1 2 3; do
  xcrun devicectl device install app --timeout 240 --device $WATCH $built/Watch/WorkoutWatch.app >/dev/null && break
  [[ $try == 3 ]] && { echo "폰에만 설치됐다. 워치 잠금을 풀고 다시 실행한다"; exit 1 }
  reach || true
done

version() { xcrun devicectl device info apps --timeout 60 --device $1 --bundle-id $2 | awk -v id=$2 '$2 == id { print $NF }' }
phone=$(version $PHONE com.kingjnu.workout)
watch=$(version $WATCH com.kingjnu.workout.watch)
echo "폰 $phone, 워치 $watch"
[[ $phone == $stamp && $watch == $stamp ]] || { echo "두 기기의 빌드가 다르다"; exit 1 }

echo "연결 확인"
said=$(mktemp)
xcrun devicectl device process launch --terminate-existing --console --device $PHONE \
  --environment-variables '{"OS_ACTIVITY_DT_MODE":"1"}' com.kingjnu.workout >$said 2>&1 &
sleep 15
kill $! 2>/dev/null || true
grep -oE '(보냄|보내지 못함) .*' $said | tail -3 || true
grep -q '보냄 paired=true installed=true' $said || { echo "폰이 워치 앱을 찾지 못했다"; exit 1 }
