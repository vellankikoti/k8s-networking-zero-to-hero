#!/usr/bin/env bash
# For CI only: put the cluster in the state a learner has after Modules 02-05,
# so later modules can be tested on their own, in parallel:
#   pod-a, pod-b, pod-c (Module 02), the kitchen with 3 replicas behind its
#   ClusterIP Service, and the pizza-shop calling http://kitchen (Modules 04-05).
set -euo pipefail
cd "$(dirname "$0")/.."

kubectl apply -f 02-pod-networking/manifests/pods.yaml
kubectl apply -f 04-why-pod-ips-break/manifests/
kubectl apply -f 05-services/manifests/kitchen-clusterip.yaml
kubectl scale deploy/kitchen --replicas=3
kubectl set env deploy/pizza-shop KITCHEN_URL=http://kitchen
kubectl rollout status deploy/kitchen --timeout=180s
kubectl rollout status deploy/pizza-shop --timeout=180s
kubectl wait --for=condition=Ready pod/pod-a pod/pod-b pod/pod-c --timeout=180s
echo "✅ Apps from Modules 02-05 are ready"
