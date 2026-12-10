#!/usr/bin/env bash
# Deletes the whole lab. Every "node" is just a Docker container, so this
# takes a few seconds and leaves your laptop exactly as it was.
set -euo pipefail

echo "🧹 Deleting kind cluster k8s-net-hero..."
kind delete cluster --name k8s-net-hero
echo "✅ Clean slate restored. Run ./scripts/setup-cluster.sh to start again."
