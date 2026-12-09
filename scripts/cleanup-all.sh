#!/usr/bin/env bash
set -euo pipefail

echo "🧹 Deleting Kind cluster k8s-net-hero..."
kind delete cluster --name k8s-net-hero
echo "✅ Clean slate restored."
