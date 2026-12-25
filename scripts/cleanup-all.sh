#!/usr/bin/env bash
# Deletes the whole lab. Every "node" is just a Docker container, so this
# takes a few seconds and leaves your laptop exactly as it was.
set -euo pipefail

echo "🧹 Deleting kind cluster k8s-networking..."
kind delete cluster --name k8s-networking
if kind get clusters 2>/dev/null | grep -qx calico-lab; then
  echo "🧹 Deleting the Module 13 Calico cluster calico-lab..."
  kind delete cluster --name calico-lab
fi
echo "✅ Clean slate restored. Run ./scripts/setup-cluster.sh to start again."
