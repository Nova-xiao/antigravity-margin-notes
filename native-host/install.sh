#!/bin/bash
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: bash $0 <CHROME_OR_EDGE_EXTENSION_ID>" >&2
  exit 1
fi

EXT_ID="$1"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
HOST_WRAPPER="$SCRIPT_DIR/run-host.sh"
HOST_NAME="com.antigravity.margin_notes"

chmod +x "$HOST_WRAPPER" "$SCRIPT_DIR/host.mjs"

MANIFEST_JSON=$(cat <<EOF
{
  "name": "$HOST_NAME",
  "description": "Antigravity Margin Notes local agy & folder sync bridge",
  "path": "$HOST_WRAPPER",
  "type": "stdio",
  "allowed_origins": [
    "chrome-extension://$EXT_ID/"
  ]
}
EOF
)

EDGE_DIR="$HOME/Library/Application Support/Microsoft Edge/NativeMessagingHosts"
CHROME_DIR="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"

mkdir -p "$EDGE_DIR" "$CHROME_DIR"
printf '%s\n' "$MANIFEST_JSON" > "$EDGE_DIR/$HOST_NAME.json"
printf '%s\n' "$MANIFEST_JSON" > "$CHROME_DIR/$HOST_NAME.json"

echo "Installed Native Messaging host for extension ID: $EXT_ID"
echo "  -> $EDGE_DIR/$HOST_NAME.json"
echo "  -> $CHROME_DIR/$HOST_NAME.json"
