#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCHEME="Obsidian Web Clipper (macOS)"
CONFIGURATION="${CONFIGURATION:-Release}"
APP_NAME="Obsidian Clipper Private.app"
ZIP_PATH="$ROOT_DIR/builds/obsidian-clipper-private-macos.zip"

if [[ -z "${DEVELOPER_DIR:-}" ]]; then
	if [[ -d "/Applications/Xcode.app/Contents/Developer" ]]; then
		export DEVELOPER_DIR="/Applications/Xcode.app/Contents/Developer"
	else
		cat <<'EOF'
Full Xcode is required to build the persistent macOS Safari app.

Current machine only has Command Line Tools. Install Xcode from the Mac App Store,
open it once, then run:

  npm run build:macos-app

If Xcode is installed somewhere else, run with:

  DEVELOPER_DIR=/path/to/Xcode.app/Contents/Developer npm run build:macos-app
EOF
		exit 1
	fi
fi

SIGNING_ARGS=()
PROVISIONING_ARGS=()
if [[ -n "${DEVELOPMENT_TEAM_ID:-}" ]]; then
	PROVISIONING_ARGS+=(-allowProvisioningUpdates)
	SIGNING_ARGS+=(DEVELOPMENT_TEAM="$DEVELOPMENT_TEAM_ID")
	SIGNING_NOTE="Signed with DEVELOPMENT_TEAM_ID=$DEVELOPMENT_TEAM_ID."
else
	SIGNING_ARGS+=(
		CODE_SIGN_STYLE=Manual
		CODE_SIGN_IDENTITY=-
		DEVELOPMENT_TEAM=
		PROVISIONING_PROFILE_SPECIFIER=
	)
	SIGNING_NOTE="Signed locally without an Apple team. Safari may hide it unless unsigned extensions are allowed."
fi

cd "$ROOT_DIR"
npx webpack --env BROWSER=safari --mode production --no-optimization-minimize

TMP_BUILD_ROOT="$(mktemp -d "/private/tmp/obsidian-clipper-private-macos.XXXXXX")"
cleanup() {
	rm -rf "$TMP_BUILD_ROOT"
}
trap cleanup EXIT

TMP_PROJECT_ROOT="$TMP_BUILD_ROOT/project"
TMP_PROJECT_PATH="$TMP_PROJECT_ROOT/xcode/Obsidian Web Clipper/Obsidian Web Clipper.xcodeproj"
TMP_DERIVED_DATA="$TMP_BUILD_ROOT/xcode-derived-data"

mkdir -p "$TMP_PROJECT_ROOT"
cp -R "$ROOT_DIR/xcode" "$TMP_PROJECT_ROOT/xcode"
cp -R "$ROOT_DIR/dist_safari" "$TMP_PROJECT_ROOT/dist_safari"

xcodebuild \
	-project "$TMP_PROJECT_PATH" \
	-scheme "$SCHEME" \
	-configuration "$CONFIGURATION" \
	-derivedDataPath "$TMP_DERIVED_DATA" \
	-destination "platform=macOS" \
	"${PROVISIONING_ARGS[@]}" \
	build \
	"${SIGNING_ARGS[@]}"

PRODUCT_PATH="$TMP_DERIVED_DATA/Build/Products/$CONFIGURATION/$APP_NAME"
if [[ ! -d "$PRODUCT_PATH" ]]; then
	echo "Build completed, but app was not found at: $PRODUCT_PATH" >&2
	exit 1
fi

mkdir -p "$ROOT_DIR/builds"
rm -f "$ZIP_PATH"
ditto -c -k --keepParent --norsrc --noextattr "$PRODUCT_PATH" "$ZIP_PATH"

cat <<EOF
Installable zip:
  $ZIP_PATH

Install:
  1. Use the zip file above.
  2. Unzip "$APP_NAME" into /Applications.
  3. Open it once.
  4. Safari -> Settings -> Extensions -> enable "Obsidian Clipper Private".

Signing:
  $SIGNING_NOTE
EOF
