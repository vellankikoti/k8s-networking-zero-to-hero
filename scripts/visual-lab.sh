#!/usr/bin/env bash
# The visual lab: the UIs that let you SEE the network you build in this course.
#
#   ./scripts/visual-lab.sh up       start them and print where to look
#   ./scripts/visual-lab.sh down     stop them
#   ./scripts/visual-lab.sh status   what's running
#
#   ADDRESS=0.0.0.0 ./scripts/visual-lab.sh up   in a browser lab (Killercoda, iximiuz
#                                                 Labs) or a VM you reach over the network
#
# What you get:
#   Edgeshark  (http://localhost:5001)   the WIRING: nodes, Pods, every veth cable, every
#                                        bridge, live. Click the fin icon on any interface
#                                        to open it in Wireshark (needs Wireshark + the
#                                        Edgeshark plugin on your desktop; optional).
#   Hubble UI  (http://localhost:12000)  the TRAFFIC: who talks to whom, live, and which
#                                        connections a policy dropped.
#   hubble     (in your terminal)        the same traffic as Hubble UI, as text: hubble observe
#   termshark  (in your terminal)        the PACKETS: Wireshark in your terminal, inside
#                                        any Pod. No install, it ships in nicolaka/netshoot:
#     kubectl debug pod-b -it --profile=netadmin --image=nicolaka/netshoot \
#       --target=nginx --env=TERM=xterm-256color -- termshark -i eth0
set -euo pipefail
cd "$(dirname "$0")/.."

ADDRESS="${ADDRESS:-127.0.0.1}"
PIDFILE="/tmp/k8s-networking-visual-lab.pids"

up() {
  docker info >/dev/null 2>&1 || { echo "❌ Docker isn't answering (see Module 00, Step 1a)."; exit 1; }

  echo "🦈 Edgeshark: the wiring of every container and Pod..."
  docker compose -f visual-lab/edgeshark.yaml up -d --quiet-pull 2>&1 | grep -vE "^ *(Container|Image|Network)" || true

  if kubectl get svc -n kube-system hubble-ui >/dev/null 2>&1; then
    echo "🛰️  Hubble UI: who talks to whom..."
    kubectl -n kube-system port-forward --address "$ADDRESS" svc/hubble-ui 12000:80 >/dev/null 2>&1 &
    echo $! >> "$PIDFILE"
    # and the connection the `hubble` command uses (localhost:4245), if it isn't running yet
    if ! hubble status >/dev/null 2>&1; then
      cilium hubble port-forward >/dev/null 2>&1 &
      echo $! >> "$PIDFILE"
    fi
  else
    echo "ℹ️  No Hubble UI yet (it comes with Cilium, Module 00 Step 4). Skipping it."
  fi
  sleep 3

  local host="localhost"; [ "$ADDRESS" = "0.0.0.0" ] && host="<this machine's address>"
  echo ""
  echo "✅ Your visual lab:"
  echo "   🦈 Edgeshark   http://$host:5001    the wiring: nodes, Pods, cables (click 'refresh' if empty)"
  kubectl get svc -n kube-system hubble-ui >/dev/null 2>&1 && \
  echo "   🛰️  Hubble UI   http://$host:12000   the traffic: who talks to whom (pick a namespace)"
  echo "   🔬 termshark   in a terminal: packets inside a Pod, e.g."
  echo "        kubectl debug pod-b -it --profile=netadmin --image=nicolaka/netshoot --target=nginx \\"
  echo "          --env=TERM=xterm-256color -- termshark -i eth0"
  [ "$ADDRESS" = "0.0.0.0" ] && echo "" && echo "   Browser lab? Open ports 5001 and 12000 in its port menu (Module 00, 'Opening a web UI')."
  echo ""
  echo "   Stop it all with: ./scripts/visual-lab.sh down"
}

down() {
  [ -f "$PIDFILE" ] && { xargs -r kill < "$PIDFILE" 2>/dev/null || true; rm -f "$PIDFILE"; }
  docker compose -f visual-lab/edgeshark.yaml down 2>&1 | grep -vE "^ *(Container|Image|Network)" || true
  echo "🧹 Visual lab stopped."
}

status() {
  docker compose -f visual-lab/edgeshark.yaml ps --format '   🦈 {{.Name}}: {{.Status}}' 2>/dev/null || true
  if [ -f "$PIDFILE" ] && xargs -r ps -p < "$PIDFILE" >/dev/null 2>&1; then
    echo "   🛰️  Hubble UI port-forward: running (http://localhost:12000)"
  else
    echo "   🛰️  Hubble UI port-forward: not running"
  fi
}

case "${1:-}" in
  up) up ;;
  down) down ;;
  status) status ;;
  *) sed -n '2,8p' "$0"; exit 1 ;;
esac
