# Module 06: Service Mesh — Linkerd 2.20 Proxy + Cilium eBPF (The Senior Architect Combo)

## How Cilium (CNI) and Linkerd (Service Mesh) Work Together
Think of your cluster like a high-security bank:
- **Cilium (eBPF Kernel Layer):** The armored roads, traffic lights, X-ray cameras (Hubble), and kernel-level firewall connecting every building.
- **Linkerd (Rust Micro-Proxy Sidecar):** The armored courier inside each Pod who automatically upgrades every HTTP/gRPC/TCP call to **zero-config mTLS**, handles L7 retries, golden-signal metrics (success rate, P99 latency, RPS), and rate-limit-aware load balancing.

### The Famous Production Gotcha (Why We Set `socketLB.hostNamespaceOnly=true`)
When Cilium runs `kubeProxyReplacement=true`, its socket-level eBPF hook normally rewrites `ClusterIP -> PodIP` *inside the Pod's network namespace* before packets ever hit `iptables`. Linkerd's `proxy-init` relies on intercepting traffic inside the Pod namespace to redirect it to the `linkerd-proxy` sidecar.
Because we configured **`--set socketLB.hostNamespaceOnly=true`** in Module 00, Cilium and Linkerd coexist cleanly!

---

## Hands-On Lab: Install Latest Linkerd (`edge-26.x` / 2.20+) & Verify mTLS

### Step 1: Install the Latest Linkerd CLI
*(Note: Open-source Linkerd publishes weekly `edge` releases; Linkerd 2.20 corresponds to `edge-26.6.3` and newer `edge-26.x` builds.)*
```bash
curl --proto '=https' --tlsv1.2 -sSfL https://run.linkerd.io/install-edge | sh
export PATH=$HOME/.linkerd2/bin:$PATH
linkerd version --client
```

### Step 2: Install Gateway API CRDs (Required by Modern Linkerd) & Pre-Check
```bash
kubectl apply -f https://github.com/kubernetes-sigs/gateway-api/releases/download/v1.2.1/standard-install.yaml
linkerd check --pre
```

### Step 3: Two-Step Control Plane Install (CRDs First, Then Control Plane)
```bash
linkerd install --crds | kubectl apply -f -
linkerd install | kubectl apply -f -
linkerd check
```

### Step 4: Deploy & Mesh Our Test Apps (`meshweb` & `meshclient`)
```bash
kubectl apply -f 06-service-mesh-linkerd-with-cilium/mesh-workloads.yaml
kubectl rollout status deploy/meshweb deploy/meshclient

# Inject the ultra-lightweight Rust linkerd-proxy sidecar into both deployments:
kubectl get deploy meshweb meshclient -o yaml | linkerd inject - | kubectl apply -f -
kubectl get pods -l 'app in (meshweb,meshclient)'
```
Notice the `READY` column jumped from `1/1` to **`2/2`**—the Linkerd proxy sidecar is live!

### Step 5: Install `linkerd-viz` & Prove mTLS + Golden Metrics!
```bash
linkerd viz install | kubectl apply -f -
linkerd viz check
```

Generate traffic from `meshclient` to `meshweb`:
```bash
kubectl exec deploy/meshclient -c netshoot -- sh -c 'for i in $(seq 1 20); do curl -s http://meshweb > /dev/null; sleep 0.2; done'
```

Inspect **verified mTLS edges** and **L7 Golden Metrics (Success %, RPS, P50/P95/P99 latency)**:
```bash
linkerd viz edges deployment
linkerd viz stat deploy
```
Look at the `SECURED` column: **`√`**! Every single packet between `meshclient` and `meshweb` is now mutually authenticated and encrypted with mTLS—and you can watch the encrypted flows simultaneously in **Hubble** (`hubble observe --pod meshweb`)!

Next up: **[Module 07: The 3 AM PagerDuty Fire Drill](../07-3am-troubleshooting-war-stories/README.md)**
