#!/usr/bin/env bash
set -euo pipefail

CLUSTER_NAME="k8s-net-hero"

# Pre-flight check for required CLIs
MISSING=()
for cmd in docker kind kubectl helm cilium hubble; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    MISSING+=("$cmd")
  fi
done

if [ ${#MISSING[@]} -ne 0 ]; then
  echo "❌ Missing required tool(s): ${MISSING[*]}"
  echo "👉 Run ./scripts/install-prereqs.sh to install everything automatically, then re-run this script."
  exit 1
fi

# Auto-start Docker and auto-refresh docker group membership on Linux (no manual newgrp needed)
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
  echo "❌ Still cannot connect to the Docker daemon. Check 'sudo systemctl status docker'."
  exit 1
fi

echo "🚀 Creating 3-node Kind cluster (${CLUSTER_NAME}) with NO default CNI and NO kube-proxy..."
kind create cluster --name "${CLUSTER_NAME}" --config 00-setup/kind-config.yaml

echo "⏳ Nodes are currently NotReady (expected—no CNI installed yet):"
kubectl get nodes

echo "🐝 Installing Cilium (eBPF kube-proxy replacement + Hubble + Linkerd-compatible socketLB)..."
# socketLB.hostNamespaceOnly=true ensures Cilium eBPF works seamlessly
# when we add Linkerd sidecar proxies in Module 06!
cilium install \
  --set kubeProxyReplacement=true \
  --set socketLB.hostNamespaceOnly=true \
  --set hubble.relay.enabled=true \
  --set hubble.ui.enabled=true \
  --set hubble.metrics.enabled="{dns,drop,tcp,flow,port-distribution,icmp,httpV2:exemplars=true;labelsContext=source_ip\,source_namespace\,source_workload\,destination_ip\,destination_namespace\,destination_workload\,traffic_direction}"

echo "⏳ Waiting for Cilium & Hubble to become healthy..."
cilium status --wait

echo "✅ Cluster ready! Notice zero kube-proxy pods:"
kubectl get nodes
kubectl get pods -n kube-system
