#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
command -v mosquitto >/dev/null && command -v mosquitto_passwd >/dev/null || { echo 'Install mosquitto and mosquitto-clients first'; exit 1; }
umask 077
mkdir -p mqtt-local
base="$PWD/mqtt-local"
if [[ ! -f "$base/passwd" ]]; then
  echo 'Set a password for bridge:'
  mosquitto_passwd -c "$base/passwd" bridge
  echo 'Set a DIFFERENT password for ui:'
  mosquitto_passwd "$base/passwd" ui || { rm -f "$base/passwd"; exit 1; }
fi
cat > "$base/acl" <<'EOF'
user bridge
topic read iotm-lab/v1/request/+
topic write iotm-lab/v1/response/+
user ui
topic write iotm-lab/v1/request/+
topic read iotm-lab/v1/response/+
EOF
# Relative paths are not portable across Mosquitto versions; generate absolute paths.
python3 - "$base" <<'PY2'
import sys,pathlib
base=pathlib.Path(sys.argv[1]);(base/'mosquitto.conf').write_text(pathlib.Path('mosquitto-lab.conf').read_text().replace('@DIR@',str(base)))
PY2
exec mosquitto -c "$base/mosquitto.conf"
