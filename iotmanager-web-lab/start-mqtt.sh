#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
if [[ ! -x .venv/bin/python ]]; then python3 -m venv .venv; fi
.venv/bin/python -c 'import aiohttp,paho.mqtt.client' 2>/dev/null || .venv/bin/python -m pip install 'aiohttp>=3.9,<4' 'paho-mqtt>=2.1,<3'
exec .venv/bin/python mqtt_bridge.py "$@"
