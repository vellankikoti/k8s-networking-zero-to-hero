#!/usr/bin/env bash
# FAST PATH: does Steps 3-5 of Module 00 (00-setup/README.md) in one go.
#
#   Step 3  create a 3-node kind cluster with NO network plugin and NO kube-proxy
#   Step 4  install Cilium (the network plugin) + Hubble
#   Step 5  give Cilium a pool of LoadBalancer IPs
#
# Use it if you have already built the cluster by hand once, or to get a fresh
# lab back quickly (./scripts/cleanup-all.sh, then this script).
#
# First time here? Don't run this. Follow 00-setup/README.md instead: you will
# watch the nodes stay NotReady with no network plugin, find out why, and fix
# it yourself. This script skips that lesson.
set -euo pipefail

CLUSTER_NAME="k8s-net-hero"
CILIUM_VERSION="${CILIUM_VERSION:-1.20.3}"
cd "$(dirname "$0")/.."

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

# Make sure Docker answers. On Linux: start the daemon if it's stopped, and if
# you were only just added to the "docker" group (your shell doesn't know yet),
# re-run this script through sudo, which starts it with your up-to-date groups.
if ! docker info >/dev/null 2>&1; then
  if [ "$(uname -s)" = "Linux" ]; then
    if command -v systemctl >/dev/null 2>&1 && ! sudo systemctl is-active --quiet docker; then
      echo "🐳 Starting Docker daemon..."
      sudo systemctl start docker
    fi
    if ! docker info >/dev/null 2>&1 && [ "${DOCKER_REEXEC:-0}" != "1" ]; then
      echo "🔄 This shell isn't in the 'docker' group yet. Re-running with your current groups..."
      sudo usermod -aG docker "$USER" >/dev/null 2>&1 || true
      exec sudo -u "$USER" env DOCKER_REEXEC=1 "$0" "$@"
    fi
  fi
fi
if ! docker info >/dev/null 2>&1; then
  echo "❌ Cannot connect to the Docker daemon. Is Docker running?"
  exit 1
fi

echo "🚀 [Module 00, Step 3] Creating 3-node kind cluster '${CLUSTER_NAME}' (no CNI, no kube-proxy)..."
kind create cluster --config 00-setup/kind-config.yaml

echo "⏳ Nodes are NotReady on purpose: there's no network plugin (CNI) yet, so Pods can't get IPs:"
kubectl get nodes

echo "🐝 [Module 00, Step 4] Installing Cilium ${CILIUM_VERSION} (eBPF kube-proxy replacement + Hubble)..."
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

echo "⏳ Waiting for Cilium + Hubble to become healthy (this is what turns the nodes Ready)..."
cilium status --wait

echo "🌐 [Module 00, Step 5] Giving Cilium a pool of LoadBalancer IPs from the Docker 'kind' network..."
PREFIX=$(docker network inspect kind -f '{{range .IPAM.Config}}{{.Subnet}} {{end}}' \
  | tr ' ' '\n' | grep -m1 '\.' | cut -d. -f1-2)
sed "s/PREFIX/${PREFIX}/g" 05-services/manifests/lb-ip-pool.yaml.tpl | kubectl apply -f -
kubectl apply -f 05-services/manifests/l2-announcement.yaml
echo "   LoadBalancer IPs will come from ${PREFIX}.255.200 - ${PREFIX}.255.250"

echo ""
echo "✅ Cluster ready: every node Ready, Cilium healthy, and no kube-proxy Pods:"
kubectl get nodes -o wide
kubectl get pods -n kube-system
echo ""
echo "👉 Next:"
echo "   1. Check what was built: 00-setup/README.md, Step 6 (health check)."
echo "      If any step above was new to you, read Steps 3-5 there to see what"
echo "      each one did and why (e.g. why the nodes were NotReady at first)."
echo "   2. Then start Module 01: 01-linux-networking/README.md"
