#!/usr/bin/env bash
set -euo pipefail

CLUSTER_NAME="k8s-net-hero"

echo "🚀 Creating 3-node Kind cluster (${CLUSTER_NAME}) with NO default CNI and NO kube-proxy..."
kind create cluster --name "${CLUSTER_NAME}" --config 00-setup/kind-config.yaml

echo "⏳ Nodes are currently NotReady (expected—no CNI installed yet):"
kubectl get nodes

echo "🐝 Installing Cilium (eBPF kube-proxy replacement + Hubble + Linkerd-compatible socketLB)..."
# Note: bpf.lbExternalClusterIP=true & socketLB.hostNamespaceOnly=true ensure
# Cilium eBPF works seamlessly when we add Linkerd sidecar proxies in Module 06!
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
