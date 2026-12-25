#!/usr/bin/env bash
# The visual lab: watch the network live while you work through the course.
#
#   ./scripts/visual-lab.sh up       start it and print where to look
#   ./scripts/visual-lab.sh down     stop it
#   ./scripts/visual-lab.sh status   what's running
#
#   ADDRESS=0.0.0.0 ./scripts/visual-lab.sh up   in a browser lab (Killercoda, iximiuz
#                                                 Labs) or a VM you reach over the network
#
# ONE page to keep open:  http://localhost:8080   🎙️ the live network console
#   - the STORY: every connection your commands cause, one plain-English line each
#     (who → whom, same node or through the tunnel, HTTP answer, DNS, 🚫 BLOCKED + why)
#   - a tab with the TRAFFIC MAP (Hubble UI, also on http://localhost:12000)
#   - a tab with the WIRING: every node, Pod and cable (Edgeshark, also on http://localhost:5001)
#
# In a terminal instead:   ./scripts/watch-traffic.sh   (the same story, as text)
# Packets, byte by byte:   kubectl debug pod-b -it --profile=netadmin --image=nicolaka/netshoot \
#                            --target=nginx --env=TERM=xterm-256color -- termshark -i eth0
#
# All open source: Cilium Hubble (Apache 2.0), Edgeshark by Siemens (MIT), termshark (MIT).
set -euo pipefail
cd "$(dirname "$0")/.."

ADDRESS="${ADDRESS:-127.0.0.1}"
PIDFILE="/tmp/k8s-networking-visual-lab.pids"
LOG="/tmp/k8s-networking-visual-lab.log"

up() {
  docker info >/dev/null 2>&1 || { echo "❌ Docker isn't answering (see Module 00, Step 1a)."; exit 1; }
  kubectl get nodes >/dev/null 2>&1 || { echo "❌ No cluster yet: build it first (Module 00, or ./scripts/setup-cluster.sh)."; exit 1; }
  [ -f "$PIDFILE" ] && down >/dev/null

  echo "🦈 Edgeshark: the wiring of every container and Pod..."
  docker compose -f visual-lab/edgeshark.yaml up -d --quiet-pull 2>&1 | grep -vE "^ *(Container|Image|Network)" || true

  if kubectl get svc -n kube-system hubble-ui >/dev/null 2>&1; then
    echo "🛰️  Hubble: who talks to whom..."
    kubectl -n kube-system port-forward --address "$ADDRESS" svc/hubble-ui 12000:80 >>"$LOG" 2>&1 &
    echo $! >> "$PIDFILE"
    if ! hubble status >/dev/null 2>&1; then          # the stream the narrator and `hubble` read
      cilium hubble port-forward >>"$LOG" 2>&1 &
      echo $! >> "$PIDFILE"
      sleep 3
    fi
    echo "🎙️  The narrator: turning the traffic into a story..."
    python3 visual-lab/narrator.py --web 8080 --address "$ADDRESS" >>"$LOG" 2>&1 &
    echo $! >> "$PIDFILE"
  else
    echo "ℹ️  No Hubble yet (it comes with Cilium, Module 00 Step 4). Only Edgeshark for now."
  fi
  sleep 3

  local host="localhost"; [ "$ADDRESS" = "0.0.0.0" ] && host="<this machine's address>"
  echo ""
  echo "✅ Open this page and keep it open while you learn:"
  echo ""
  echo "   🎙️  http://$host:8080    the live network console: every connection as a story,"
  echo "                              plus the traffic map and the wiring in tabs"
  echo ""
  echo "   Also on their own:  🛰️ Hubble UI http://$host:12000   🦈 Edgeshark http://$host:5001"
  echo "   In a terminal:      ./scripts/watch-traffic.sh"
  [ "$ADDRESS" = "0.0.0.0" ] && echo "" && echo "   Browser lab? Open ports 8080, 12000 and 5001 in its port menu (Module 00, 'Opening a web UI')."
  echo ""
  echo "   Try it now:  kubectl exec pod-a -- curl -s -o /dev/null http://kitchen"
  echo "   Stop it all: ./scripts/visual-lab.sh down"
}

down() {
  [ -f "$PIDFILE" ] && { xargs -r kill < "$PIDFILE" 2>/dev/null || true; rm -f "$PIDFILE"; }
  docker compose -f visual-lab/edgeshark.yaml down 2>&1 | grep -vE "^ *(Container|Image|Network)" || true
  echo "🧹 Visual lab stopped."
}

status() {
  docker compose -f visual-lab/edgeshark.yaml ps --format '   🦈 {{.Name}}: {{.Status}}' 2>/dev/null || true
  for p in "narrator.py --web 8080:🎙️  console      http://localhost:8080" "svc/hubble-ui 12000:🛰️  Hubble UI    http://localhost:12000"; do
    if pgrep -f "${p%%:*}" >/dev/null; then echo "   ${p#*:}  running"; else echo "   ${p#*:}  not running"; fi
  done
}

case "${1:-}" in
  up) up ;;
  down) down ;;
  status) status ;;
  *) sed -n '2,8p' "$0"; exit 1 ;;
esac
