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
#   - a tab with RADAR: the live traffic map (who calls whom, HTTP latency, drops) and the
#     topology of every Service, Deployment and Pod (also on http://localhost:9280)
#   - a tab with the TRAFFIC MAP (Hubble UI, also on http://localhost:12000)
#   - a tab with the WIRING: every node, Pod and cable (Edgeshark, also on http://localhost:5001)
#
# In a terminal instead:   ./scripts/watch-traffic.sh   (the same story, as text)
# Packets, byte by byte:   kubectl debug pod-b -it --profile=netadmin --image=nicolaka/netshoot \
#                            --target=nginx --env=TERM=xterm-256color -- termshark -i eth0
#
# All open source: Cilium Hubble (Apache 2.0), Radar by Skyhook (Apache 2.0),
# Edgeshark by Siemens (MIT), termshark (MIT). Why these: visual-lab/TOOLS.md
set -euo pipefail
cd "$(dirname "$0")/.."

ADDRESS="${ADDRESS:-127.0.0.1}"
PIDFILE="/tmp/k8s-networking-visual-lab.pids"
LOG="/tmp/k8s-networking-visual-lab.log"
CLUSTER="${CLUSTER_NAME:-k8s-networking}"
RADAR_IMAGE="ghcr.io/skyhook-io/radar:1.25.0"
RADAR_KUBECONFIG="${HOME}/.cache/k8s-networking/radar-kubeconfig"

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

  echo "📡 Radar: the live traffic map and the topology of everything..."
  # Radar runs as a container on kind's own network, so it reaches the API server by
  # its internal name (same on Linux, macOS and Windows). Its kubeconfig holds admin
  # credentials: keep it readable by you only, and run the container as you.
  mkdir -p "$(dirname "$RADAR_KUBECONFIG")"
  (umask 077; kind get kubeconfig --name "$CLUSTER" --internal > "$RADAR_KUBECONFIG")
  docker rm -f k8s-networking-radar >/dev/null 2>&1 || true
  docker run -d --name k8s-networking-radar --network kind -p "$ADDRESS:9280:9280" \
    --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$RADAR_KUBECONFIG:/kubeconfig:ro" \
    "$RADAR_IMAGE" --kubeconfig=/kubeconfig --no-browser >>"$LOG" 2>&1 \
    || echo "   ⚠️  Radar didn't start (see $LOG). Everything else still works."
  sleep 3

  local host="localhost"; [ "$ADDRESS" = "0.0.0.0" ] && host="<this machine's address>"
  echo ""
  echo "✅ Open this page and keep it open while you learn:"
  echo ""
  echo "   🎙️  http://$host:8080    the live network console: every connection as a story,"
  echo "                              plus Radar, Hubble UI and Edgeshark in tabs"
  echo ""
  echo "   Also on their own:  📡 Radar http://$host:9280 (Live Traffic, Topology)"
  echo "                       🛰️ Hubble UI http://$host:12000   🦈 Edgeshark http://$host:5001"
  echo "   In a terminal:      ./scripts/watch-traffic.sh"
  [ "$ADDRESS" = "0.0.0.0" ] && echo "" && echo "   Browser lab? Open ports 8080, 9280, 12000 and 5001 in its port menu (Module 00, 'Opening a web UI')."
  echo ""
  echo "   Try it now:  kubectl exec pod-a -- curl -s -o /dev/null http://kitchen"
  echo "   Stop it all: ./scripts/visual-lab.sh down"
}

down() {
  [ -f "$PIDFILE" ] && { xargs -r kill < "$PIDFILE" 2>/dev/null || true; rm -f "$PIDFILE"; }
  docker compose -f visual-lab/edgeshark.yaml down 2>&1 | grep -vE "^ *(Container|Image|Network)" || true
  docker rm -f k8s-networking-radar >/dev/null 2>&1 || true
  rm -f "$RADAR_KUBECONFIG"
  echo "🧹 Visual lab stopped."
}

status() {
  docker compose -f visual-lab/edgeshark.yaml ps --format '   🦈 {{.Name}}: {{.Status}}' 2>/dev/null || true
  docker ps --filter name=k8s-networking-radar --format '   📡 Radar: {{.Status}}  http://localhost:9280' 2>/dev/null || true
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
