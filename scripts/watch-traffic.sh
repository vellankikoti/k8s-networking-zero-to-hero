#!/usr/bin/env bash
# The traffic narrator in your terminal: every connection in the cluster, one
# plain-English line each, as it happens. Keep it open in a second terminal
# while you run the course's commands in the first.
#
#   ./scripts/watch-traffic.sh                    everything in your apps' namespaces
#   ./scripts/watch-traffic.sh --pod pod-a        only traffic to or from pod-a
#   ./scripts/watch-traffic.sh --all              include system traffic (kube-system, probes)
#
# Any `hubble observe` filter works (--namespace, --label, --port, --verdict DROPPED ...).
# The same story is in the browser: ./scripts/visual-lab.sh up → http://localhost:8080
set -euo pipefail
cd "$(dirname "$0")/.."

if ! hubble status >/dev/null 2>&1; then
  echo "🛰️  Connecting to Hubble first..."
  cilium hubble port-forward >/dev/null 2>&1 &
  trap 'kill $! 2>/dev/null' EXIT
  sleep 3
fi
ARGS=("$@")
python3 visual-lab/narrator.py "${ARGS[@]}"
