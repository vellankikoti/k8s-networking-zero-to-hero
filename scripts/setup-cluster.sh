#!/usr/bin/env bash
# Speed-run version of Module 00 (00-setup/README.md).
#
# It runs the SAME steps as the README, in the SAME order, and prints what each
# one proves. If you already know how to build a kind cluster + install Cilium,
# just run this. If not, follow the README by hand first (you learn far more).
#
#   ./scripts/setup-cluster.sh            run straight through
#   GUIDED=1 ./scripts/setup-cluster.sh   pause after each step so you can read
#                                         (and poke around in another terminal)
set -euo pipefail

CLUSTER_NAME="k8s-networking"
CILIUM_VERSION="${CILIUM_VERSION:-1.20.3}"
SELF="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"   # absolute path, so the re-run below works from any folder
USER="${USER:-$(id -un)}"                                 # some shells (containers, sudo, cron) don't set USER
cd "$(dirname "$SELF")/.."

# Pre-flight check for required CLIs
MISSING=()
for cmd in docker kind kubectl helm cilium hubble; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    MISSING+=("$cmd")
  fi
done
if [ ${#MISSING[@]} -ne 0 ]; then
  echo "❌ Missing required tool(s): ${MISSING[*]}"
  echo "👉 Run ./scripts/install-prereqs.sh first, then re-run this script."
  exit 1
fi

# Auto-start Docker. If the user was JUST added to the 'docker' group, this
# terminal doesn't know yet (Linux applies groups at login). Re-running the
# script under a fresh sudo session picks the group up.
if ! docker info >/dev/null 2>&1; then
  if [ "$(uname -s)" = "Linux" ]; then
    if command -v systemctl >/dev/null 2>&1 && ! sudo systemctl is-active --quiet docker; then
      echo "🐳 Starting Docker daemon..."
      sudo systemctl start docker
    fi
    if ! docker info >/dev/null 2>&1 && [ "${DOCKER_REEXEC:-0}" != "1" ]; then
      echo "🔄 Picking up your new 'docker' group membership (re-running in a fresh session)..."
      exec sudo -u "$USER" env DOCKER_REEXEC=1 "$SELF" "$@"
    fi
  fi
fi
if ! docker info >/dev/null 2>&1; then
  echo "❌ Cannot connect to the Docker daemon. Is Docker running?"
  exit 1
fi


# Already built? kind refuses to create a second cluster with the same name.
if kind get clusters 2>/dev/null | grep -qx "${CLUSTER_NAME}"; then
  echo "ℹ️  A cluster named '${CLUSTER_NAME}' already exists, so there's nothing to build."
  echo "   Keep using it, or start over with:  ./scripts/cleanup-all.sh && ./scripts/setup-cluster.sh"
  exit 0
fi

GUIDED="${GUIDED:-0}"
step() { echo ""; echo "━━━━ $1 ━━━━"; }
why()  { echo "   💡 $1"; }
pause() { if [ "$GUIDED" = "1" ]; then read -r -p "   ⏎ Enter to continue (Ctrl-C to stop)... " _; fi; }

step "Step 1/4 · README Step 3 — create 3 'machines' (kind nodes = Docker containers)"
why "kind-config.yaml sets disableDefaultCNI + kubeProxyMode none: we build the network ourselves."
kind create cluster --config 00-setup/kind-config.yaml
echo "   Your 'machines' are just containers:"
docker ps --format '   {{.Names}}\t{{.Status}}' | grep "${CLUSTER_NAME}" || true
pause

step "Step 2/4 · NotReady is EXPECTED here — no CNI yet (the lesson of this module)"
kubectl get nodes
echo ""
echo "   Why NotReady? The kubelet's own words:"
kubectl describe node "${CLUSTER_NAME}-worker" | grep -i "cni" | head -n 1 | sed 's/^ */   → /' || true
echo ""
echo "   The CNI config folder on a node (empty = no road system):"
docker exec "${CLUSTER_NAME}-worker" ls -A /etc/cni/net.d/ | sed 's/^/   → /'
echo "   (nothing listed above means empty)"
echo ""
echo "   CoreDNS (cluster phone book) can't start without Pod networking, and there is no kube-proxy Pod:"
kubectl get pods -n kube-system | grep -E "NAME|coredns|kube-proxy" || true
why "Kubernetes ships NO network plugin. Installing one is the next step."
pause

step "Step 3/4 · README Step 4 — install Cilium ${CILIUM_VERSION} (the CNI, kube-proxy replacement, Hubble)"
why "kubeProxyReplacement=true → eBPF does Service load balancing.  hubble.* → traffic cameras."
why "socketLB.hostNamespaceOnly=true → keeps Linkerd (Module 11) working.  l2announcements → LoadBalancer IPs on kind."
cilium install --version "${CILIUM_VERSION}" \
  --set kubeProxyReplacement=true \
  --set socketLB.hostNamespaceOnly=true \
  --set l2announcements.enabled=true \
  --set externalIPs.enabled=true \
  --set k8sClientRateLimit.qps=20 \
  --set k8sClientRateLimit.burst=40 \
  --set prometheus.enabled=true \
  --set operator.prometheus.enabled=true \
  --set hubble.relay.enabled=true \
  --set hubble.ui.enabled=true \
  --set hubble.metrics.enableOpenMetrics=true \
  --set hubble.metrics.enabled="{dns,drop,tcp,flow,port-distribution,icmp,httpV2:exemplars=true;labelsContext=source_ip\,source_namespace\,source_workload\,destination_ip\,destination_namespace\,destination_workload\,traffic_direction}"

# Hosts with IPv6 switched off: hubble-ui's web server also listens on [::] and would
# crash-loop ("Address family not supported"). Make it listen on IPv4 only.
if ! docker exec "${CLUSTER_NAME}-control-plane" test -e /proc/net/if_inet6; then
  why "This machine has IPv6 switched off: telling hubble-ui to listen on IPv4 only."
  until kubectl -n kube-system get cm hubble-ui-nginx >/dev/null 2>&1; do sleep 2; done
  kubectl -n kube-system get cm hubble-ui-nginx -o yaml | sed '/listen *\[::\]:8081;/d' | kubectl replace -f - >/dev/null
  kubectl -n kube-system rollout restart deploy/hubble-ui >/dev/null || true
fi

echo "   ⏳ Waiting for Cilium + Hubble to become healthy (1–3 min)..."
cilium status --wait
echo ""
echo "   Same nodes as before — now look at them:"
kubectl wait --for=condition=Ready nodes --all --timeout=180s >/dev/null
kubectl get nodes
echo ""
echo "   The CNI folder now holds the road instructions:"
docker exec "${CLUSTER_NAME}-worker" ls /etc/cni/net.d/ | sed 's/^/   → /'
why "Before: NotReady + empty folder. After: Ready + 05-cilium.conflist. THAT is what a CNI does."
pause

step "Step 4/4 · README Step 5 — LoadBalancer IP pool (cloud providers do this for you; on kind Cilium does)"
PREFIX=$(docker network inspect kind -f '{{range .IPAM.Config}}{{.Subnet}} {{end}}' \
  | tr ' ' '\n' | grep -m1 '\.' | cut -d. -f1-2)
sed "s/PREFIX/${PREFIX}/g" 05-services/manifests/lb-ip-pool.yaml.tpl | kubectl apply -f -
kubectl apply -f 05-services/manifests/l2-announcement.yaml
why "type: LoadBalancer Services (Module 05) will get IPs from ${PREFIX}.255.200 - ${PREFIX}.255.250."
kubectl get ciliumloadbalancerippools

echo ""
echo "✅ Cluster ready. Final proof — all Ready, zero kube-proxy Pods:"
kubectl get nodes -o wide
kubectl get pods -n kube-system -l k8s-app=kube-proxy 2>&1 | sed 's/^/   kube-proxy: /'
echo ""
echo "🧭 What you just skipped by using the script: typing the 4 steps and reading the"
echo "   NotReady → Ready transition yourself. Read 00-setup/README.md Steps 3–5 to see"
echo "   WHY each step exists, then continue below."
echo ""
echo "👉 Next: open 01-linux-networking/README.md"
