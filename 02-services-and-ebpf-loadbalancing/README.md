# Module 02: Services & Killing `kube-proxy` with Cilium eBPF

## The Funny Analogy: "Reading a 10,000-Page Phonebook vs. Hash Map Speed Dial"
In classic Kubernetes, `kube-proxy` watches Services and writes thousands of `iptables` NAT rules on every node.
- Have 10 Services? `iptables` is fine.
- Have 5,000 Services? Every single new connection forces the Linux kernel to walk sequentially down a massive linked list of rules ($O(n)$). Worse, whenever *one* Pod restarts, `kube-proxy` has to rewrite huge chunks of the rule table!

**Cilium eBPF** throws the phonebook in the trash and uses an **eBPF Hash Map** ($O(1)$ constant-time lookup). Whether you have 5 Services or 50,000 Services, lookup time stays flat at microseconds!

---

## Hands-On Lab: Inspect Live eBPF Load-Balancer Maps

### Step 1: Deploy a 3-Replica App and ClusterIP Service
```bash
kubectl apply -f 02-services-and-ebpf-loadbalancing/website-deployment-svc.yaml
kubectl rollout status deployment/website
```

### Step 2: Use `EndpointSlice` (The Modern Replacement for `Endpoints`)
Large Services used to choke the Kubernetes API server because the legacy `Endpoints` object stored *every* Pod IP in one giant blob. Modern Kubernetes splits them into **`EndpointSlices`**:

```bash
kubectl get svc website
kubectl get endpointslices -l kubernetes.io/service-name=website
```

### Step 3: Verify `kube-proxy` Is Gone and Inspect Cilium's eBPF Service Map!
```bash
# Confirm zero kube-proxy pods exist
kubectl get pods -n kube-system -l k8s-app=kube-proxy

# Inspect Cilium's kernel-level eBPF Load Balancer map
kubectl -n kube-system exec ds/cilium -- cilium-dbg service list
```
Look at the output: your `website` ClusterIP maps directly to the 3 Pod IPs inside an in-kernel BPF hash table!

You can even inspect the raw BPF load-balancer table directly:
```bash
kubectl -n kube-system exec ds/cilium -- cilium-dbg bpf lb list
```

### Step 4: Test Chaos Resilience (Watch eBPF Self-Heal)
Delete one Pod and watch Cilium update the eBPF map automatically without dropping traffic:

```bash
POD_TO_KILL=$(kubectl get pod -l app=website -o jsonpath='{.items[0].metadata.name}')
kubectl delete pod "$POD_TO_KILL"
kubectl -n kube-system exec ds/cilium -- cilium-dbg service list
```
The dead Pod IP disappears and the newly scheduled Pod IP takes its place immediately.

*(Keep `website` running—we will use it in Module 03!)*

Next up: **[Module 03: CoreDNS, StatefulSets & The `ndots:5` Trap](../03-coredns-statefulsets-ndots/README.md)**
