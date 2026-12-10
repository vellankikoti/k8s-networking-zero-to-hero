# Module 07: The 3 AM PagerDuty Fire Drill (Elite Troubleshooting Playbook)

It is 3:07 AM. PagerDuty screams: **"Checkout is DOWN! `storefront` cannot reach `checkout-svc`!"**

Junior engineers restart Pods and pray. **You** are going to trace the packet from DNS -> EndpointSlice -> eBPF Map -> Hubble Policy Verdict and fix both root causes in under 3 minutes.

---

## Step 1: Break Production!
```bash
kubectl apply -f 07-3am-troubleshooting-war-stories/broken-prod-scenario.yaml
kubectl -n prod-incident wait --for=condition=Ready pod/storefront --timeout=60s

# Reproduce the outage:
kubectl -n prod-incident exec storefront -- curl -s --max-time 3 http://checkout-svc || echo "OUTAGE CONFIRMED!"
```

## Step 2: Run the 5-Step Elite Platform Engineer Debugging Checklist

1. **Check DNS first:**
   ```bash
   kubectl -n prod-incident exec storefront -- dig +short checkout-svc.prod-incident.svc.cluster.local
   ```
   DNS resolves to a ClusterIP! So DNS is healthy.

2. **Check `EndpointSlices` (Are any Pods behind the Service?):**
   ```bash
   kubectl -n prod-incident get endpointslices -l kubernetes.io/service-name=checkout-svc
   ```
   **AHA! BUG #1 FOUND:** `ENDPOINTS` is `<none>`! The Service selector says `app: checkout`, while the Pods are labeled `app: checkout-api`. Fix it:
   ```bash
   kubectl -n prod-incident patch svc checkout-svc -p '{"spec":{"selector":{"app":"checkout-api"}}}'
   kubectl -n prod-incident get endpointslices -l kubernetes.io/service-name=checkout-svc
   ```

3. **Retry the request—WAIT, IT STILL FAILS?!**
   ```bash
   kubectl -n prod-incident exec storefront -- curl -s --max-time 3 http://checkout-svc || echo "STILL BLOCKED!"
   ```

4. **Ask Hubble (Cilium's X-Ray Vision) WHY it dropped:**
   ```bash
   hubble observe -n prod-incident --verdict DROPPED --last 10
   ```
   **AHA! BUG #2 FOUND:** Hubble immediately reports `DROPPED (Policy denied)` from `prod-incident/storefront` -> `prod-incident/checkout-api`! Inspect the policy:
   ```bash
   kubectl -n prod-incident get cnp -o yaml
   ```
   Patch the policy to allow `role: storefront` (or delete `deny-storefront` if unintended):
   ```bash
   kubectl -n prod-incident delete cnp deny-storefront
   ```

5. **Confirm Production Is Restored:**
   ```bash
   kubectl -n prod-incident exec storefront -- curl -s http://checkout-svc | grep "<title>"
   ```
   `200 OK`! Go back to sleep like a hero.

---

## Your Permanent Pocket Cheat Sheet

| Symptom | First Command to Run |
| :--- | :--- |
| Service name won't resolve / high latency | `kubectl exec <pod> -- dig +short <svc>.<ns>.svc.cluster.local` & check `ndots:5` |
| Connection refused / no route to backend | `kubectl get endpointslices -l kubernetes.io/service-name=<svc>` |
| Verify Cilium eBPF Service LB map | `kubectl -n kube-system exec ds/cilium -- cilium-dbg service list` |
| Mysterious timeout / silent packet drop | `hubble observe -n <ns> --verdict DROPPED -f` |
| Inspect L7 HTTP errors without sidecars | `hubble observe -n <ns> --protocol http -f` |
| Verify Linkerd mTLS & P99 latency | `linkerd viz edges deploy` & `linkerd viz stat deploy` |
| Full cluster CNI health test | `cilium connectivity test` |

### Clean Up the Entire Lab
```bash
./scripts/cleanup-all.sh
```

Congratulations—you have gone from **Zero to Hero** in Kubernetes Networking with Cilium eBPF, Emissary-ingress, and Linkerd!
