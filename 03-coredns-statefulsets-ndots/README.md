# Module 03: CoreDNS, Headless Services, StatefulSets & The `ndots:5` Trap

## The Funny Story: "The Overly Polite Receptionist"
When an app inside a Pod tries to reach `api.stripe.com`, Kubernetes injects `/etc/resolv.conf` with **`options ndots:5`**.

Because `api.stripe.com` only has **2 dots** (fewer than 5!), the Linux resolver acts like an overly polite office receptionist:
1. *"Let me check if `api.stripe.com.default.svc.cluster.local` works here..."* -> `NXDOMAIN`
2. *"Okay, how about `api.stripe.com.svc.cluster.local`?"* -> `NXDOMAIN`
3. *"Maybe `api.stripe.com.cluster.local`?"* -> `NXDOMAIN`
4. *"Oh! You meant the REAL `api.stripe.com` on the internet!"* -> Success!

In high-traffic production clusters, this **multiplies DNS queries by 4x–8x**, saturating CoreDNS and causing random 5-second `conntrack` timeouts. Knowing how `ndots:5` works is an instant Senior Platform Engineer badge of honor!

---

## Hands-On Lab: CoreDNS, Headless Services & StatefulSets

### Step 1: Launch a Network Swiss-Army-Knife Pod (`netshoot`)
```bash
kubectl run dns-client --image=nicolaka/netshoot -- sleep 3600
kubectl wait --for=condition=Ready pod/dns-client --timeout=60s
```

Inspect its `/etc/resolv.conf`:
```bash
kubectl exec dns-client -- cat /etc/resolv.conf
```
Notice `nameserver 10.96.0.10` (the ClusterIP of `kube-dns` / CoreDNS in `kube-system`) and `options ndots:5`.

### Step 2: Resolve a Normal ClusterIP Service vs. a Headless Service
```bash
# Normal ClusterIP returns ONE virtual IP:
kubectl exec dns-client -- dig +short website.default.svc.cluster.local

# Apply a Headless Service (clusterIP: None):
kubectl apply -f 03-coredns-statefulsets-ndots/headless-service.yaml

# Headless DNS returns ALL backend Pod IPs directly!
kubectl exec dns-client -- dig +short headlesswebsite.default.svc.cluster.local
```

### Step 3: StatefulSets (Stable Per-Pod DNS Identities)
Stateless Pods are cattle (random names). Stateful workloads (Kafka, Cassandra, PostgreSQL) are pets—each Pod needs a permanent DNS name that survives restarts:

```bash
kubectl apply -f 03-coredns-statefulsets-ndots/statefulset-db.yaml
kubectl rollout status statefulset/webstate

# Query SRV records to see every stable pod hostname:
kubectl exec dns-client -- dig +short SRV webstate.default.svc.cluster.local

# Hit Pod #1 directly by its guaranteed DNS name:
kubectl exec dns-client -- curl -s http://webstate-1.webstate.default.svc.cluster.local | grep "<title>"
```

### Step 4: Fix the `ndots:5` Trap
To prevent external API calls from spamming CoreDNS:
1. Use a trailing dot in code/config (`api.stripe.com.`), **or**
2. Override `ndots` in your Pod spec:
   ```yaml
   dnsConfig:
     options:
       - name: ndots
         value: "2"
   ```

### Clean Up
```bash
kubectl delete -f 03-coredns-statefulsets-ndots/headless-service.yaml
kubectl delete -f 03-coredns-statefulsets-ndots/statefulset-db.yaml
kubectl delete pod dns-client
```

Next up: **[Module 04: Why Cilium Is the Observability Expert (Hubble + L7 Security)](../04-cilium-observability-hubble-security/README.md)**
