#!/usr/bin/env bash
# One-shot version of Module 00. Prefer typing the steps yourself the first
# time (see 00-setup/README.md): you learn far more watching each stage.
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

# Auto-start Docker and refresh docker group membership on Linux
if ! docker info >/dev/null 2>&1; then
  if [ "$(uname -s)" = "Linux" ]; then
    if command -v systemctl >/dev/null 2>&1 && ! sudo systemctl is-active --quiet docker; then
      echo "🐳 Starting Docker daemon..."
      sudo systemctl start docker
    fi
    if ! docker info >/dev/null 2>&1 && [ "${DOCKER_REEXEC:-0}" != "1" ]; then
      echo "🔄 Refreshing docker group permissions automatically..."
      sudo usermod -aG docker "$USER" >/dev/null 2>&1 || true
      exec sudo -u "$USER" DOCKER_REEXEC=1 "$0" "$@"
    fi
  fi
fi
if ! docker info >/dev/null 2>&1; then
  echo "❌ Cannot connect to the Docker daemon. Is Docker running?"
  exit 1
fi

echo "🚀 Step 1/4: creating 3-node kind cluster '${CLUSTER_NAME}' (no CNI, no kube-proxy)..."
kind create cluster --config 00-setup/kind-config.yaml

echo "⏳ Nodes are NotReady on purpose (no CNI yet = no Pod network):"
kubectl get nodes

echo "🐝 Step 2/4: installing Cilium ${CILIUM_VERSION} (eBPF kube-proxy replacement + Hubble)..."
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

echo "⏳ Step 3/4: waiting for Cilium + Hubble to become healthy..."
cilium status --wait

echo "🌐 Step 4/4: giving Cilium a pool of LoadBalancer IPs from the Docker 'kind' network..."
PREFIX=$(docker network inspect kind -f '{{range .IPAM.Config}}{{.Subnet}} {{end}}' \
  | tr ' ' '\n' | grep -m1 '\.' | cut -d. -f1-2)
sed "s/PREFIX/${PREFIX}/g" 05-services/manifests/lb-ip-pool.yaml.tpl | kubectl apply -f -
kubectl apply -f 05-services/manifests/l2-announcement.yaml
echo "   LoadBalancer IPs will come from ${PREFIX}.255.200 - ${PREFIX}.255.250"

echo ""
echo "✅ Cluster ready! Notice: every node Ready, and zero kube-proxy Pods:"
kubectl get nodes -o wide
kubectl get pods -n kube-system
echo ""
echo "👉 Next: open 01-linux-networking/README.md"
