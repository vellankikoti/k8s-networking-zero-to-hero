# Module 06 — DNS: CoreDNS, Headless Services and the `ndots:5` Trap

> **Goal:** understand how the name `kitchen` becomes an IP, what lives in a Pod's `/etc/resolv.conf`, why one innocent lookup can become **4 DNS queries**, how **headless Services** and **StatefulSets** give Pods permanent names, and how to **watch every DNS query live** with Hubble.

![DNS and ndots](../docs/images/dns-ndots.svg)

> 📥 **Landed here directly?** Get the course code first; every command below runs from the repository root:
>
> ```bash
> git clone https://github.com/vellankikoti/k8s-networking-zero-to-hero.git
> cd k8s-networking-zero-to-hero
> ```
>
> No cluster yet? Build it in [Module 00](../00-setup/README.md): install each tool by hand (Step 1), then create the cluster (Steps 2–6). Already know how? `./scripts/setup-cluster.sh` does Steps 3–5 in one go.

---

> 🎬 **See it move first:** [A DNS lookup, step by step](https://network.learnk8s.in/animations/#dns). Step through the packet's journey and watch its headers change, then come back and prove it here. (Offline: open `docs/animations/index.html` from your clone.)

## What you will learn

- [ ] Who answers DNS inside the cluster (**CoreDNS**) and how Pods find it
- [ ] Every line of a Pod's **`/etc/resolv.conf`**
- [ ] The full DNS name of a Service: `<service>.<namespace>.svc.cluster.local`
- [ ] **Search domains** and **`ndots:5`** (and why they multiply your queries)
- [ ] **Headless Services**: DNS returns every Pod IP
- [ ] **StatefulSets**: stable per-Pod names like `oven-1.oven`
- [ ] **SRV records**, and watching DNS queries in **Hubble**

---

## The story: the restaurant receptionist 📒

When the pizza shop calls "the kitchen", it doesn't know any number. It asks the **receptionist** (CoreDNS), who looks in the **staff directory** (the Kubernetes API) and answers "extension 10.96.143.30".

The receptionist is a bit literal-minded though. If you ask for "api.github.com", she first checks "api.github.com **in our building**", then "**in our company**", then "**in our city**"... and only then "the real api.github.com". That's `ndots:5`.

---

## 🎙️ Watch it live

> 🧭 **See it as an animation:** [Network Explorer, Lesson 6: one name, eight questions](https://network.learnk8s.in/explorer/?lesson=dns-ndots) follows it hop by hop, with real captures.

> 🧭 **See this module as an animation first:** the [Network Explorer](https://network.learnk8s.in/explorer/) follows one request through the cluster (steps 2–3, the DNS question).

Keep the **live network console** open next to your terminal while you do this module: run `./scripts/visual-lab.sh up` from the course folder and open <http://localhost:8080> ([what it is](../big-picture/README.md#stop-0-build-the-lab-5-minutes)). Every connection your commands cause shows up there as one plain-English line. Press **— mark —** before a command to see exactly what *that* command did.

Once you apply `dns-visibility.yaml` (Part 3, the `ndots:5` trap), the console shows every DNS **question and answer**. The `ndots` trap from this module, live: one `nslookup nothere` makes the Pod try its whole search list before giving up:

```text
12:13:42  📦 pod-a asks 📒 "kitchen.default.svc.cluster.local"   → 10.96.49.50
12:13:42  📦 pod-a asks 📒 "nothere.default.svc.cluster.local"   → NXDOMAIN: no such name
12:13:42  📦 pod-a asks 📒 "nothere.svc.cluster.local"   → NXDOMAIN: no such name
12:13:42  📦 pod-a asks 📒 "nothere.cluster.local"   → NXDOMAIN: no such name
12:13:42  📦 pod-a asks 📒 "nothere"   → NXDOMAIN: no such name
```

---

## Before you start

You need `pod-a` (Module 02) and the `kitchen` Deployment (3 replicas) + Service (Module 05).

```bash
kubectl get pod pod-a
kubectl get deploy/kitchen svc/kitchen
```

---

## Part 1 — Who answers DNS?

```bash
kubectl -n kube-system get svc kube-dns
kubectl -n kube-system get pods -l k8s-app=kube-dns -o wide
```

```text
NAME       TYPE        CLUSTER-IP   EXTERNAL-IP   PORT(S)                  AGE
kube-dns   ClusterIP   10.96.0.10   <none>        53/UDP,53/TCP,9153/TCP   76m

NAME                       READY   STATUS    RESTARTS   AGE   IP            NODE
coredns-559f6c778d-lcfpf   1/1     Running   0          76m   10.244.1.72   k8s-networking-worker2
coredns-559f6c778d-wqs4s   1/1     Running   0          76m   10.244.1.92   k8s-networking-worker2
```

DNS in Kubernetes is **just another app**: two CoreDNS Pods behind a normal ClusterIP Service called `kube-dns` (name kept for history). Everything you learned in Module 05 applies to it — that's why DNS kept working while you deleted Pods.

(Remember Module 00? CoreDNS was `Pending` until Cilium was installed. No network → no DNS → nothing works.)

### CoreDNS's brain: the Corefile

```bash
kubectl -n kube-system get configmap coredns -o jsonpath='{.data.Corefile}'
```

| Line | What it means |
|---|---|
| `kubernetes cluster.local in-addr.arpa ip6.arpa` | Answer names ending in `cluster.local` from the Kubernetes API (Services, Pods), plus reverse lookups |
| `forward . /etc/resolv.conf` | Everything else (`google.com`) → ask the node's upstream DNS |
| `cache 30` | Remember answers for 30 seconds |
| `loadbalance` | Shuffle the order of multiple A records |
| `prometheus :9153` | Metrics (that's the 9153 port on the Service) |
| `errors`, `health`, `ready`, `loop`, `reload` | Logging, health checks, loop detection, auto-reload on config change |

---

## Part 2 — Inside a Pod's `/etc/resolv.conf`

```bash
kubectl exec pod-a -- cat /etc/resolv.conf
```

```text
search default.svc.cluster.local svc.cluster.local cluster.local
nameserver 10.96.0.10
options ndots:5
```

The **kubelet** writes this file into every Pod (unless the Pod uses `hostNetwork` or a custom `dnsPolicy`).

| Line | Meaning |
|---|---|
| `nameserver 10.96.0.10` | Send every DNS query to the `kube-dns` Service ClusterIP |
| `search default.svc.cluster.local ...` | Suffixes to **try appending** to short names. The first one contains **the Pod's own namespace** (`default`) |
| `options ndots:5` | "If a name has **fewer than 5 dots**, try the search suffixes **first**" |

### Full names of a Service

Every Service gets an **A record**: `<service>.<namespace>.svc.cluster.local`.

```bash
kubectl exec pod-a -- dig +short kitchen.default.svc.cluster.local
```

```text
10.96.143.30
```

Thanks to the search list, all of these work from a Pod in `default`:

| You type | Becomes | Works from another namespace? |
|---|---|---|
| `kitchen` | `kitchen.default.svc.cluster.local` | ❌ (it would look in **that** namespace) |
| `kitchen.default` | `kitchen.default.svc.cluster.local` | ✅ |
| `kitchen.default.svc` | `kitchen.default.svc.cluster.local` | ✅ |
| `kitchen.default.svc.cluster.local.` | (exact, trailing dot = "no search") | ✅ |

> 💡 Note: `dig` ignores the search list by default; add `+search` to make it behave like an app: `kubectl exec pod-a -- dig +search +short kitchen`. `nslookup`, `curl` and real apps use the search list.

---

## Part 3 — The `ndots:5` trap 🪤

Let's watch the receptionist work. Turn on DNS visibility (a Cilium policy that sends DNS through Cilium's DNS proxy so Hubble can see query names — it **allows everything**, it only watches):

```bash
kubectl apply -f 06-dns-coredns/manifests/dns-visibility.yaml
cilium hubble port-forward &     # if not already running
sleep 3                           # give the port-forward a moment to start listening
```

Now look up an external name:

```bash
kubectl exec pod-a -- curl -s -o /dev/null --max-time 3 http://api.github.com
hubble observe --from-pod default/pod-a --protocol dns --last 10
```

```text
pod-a -> coredns:53 dns-request proxy FORWARDED (DNS Query api.github.com.default.svc.cluster.local. A)
pod-a -> coredns:53 dns-request proxy FORWARDED (DNS Query api.github.com.svc.cluster.local. A)
pod-a -> coredns:53 dns-request proxy FORWARDED (DNS Query api.github.com.cluster.local. A)
pod-a -> coredns:53 dns-request proxy FORWARDED (DNS Query api.github.com. A)
```

**4 queries for one name** (8 if the app also asks for IPv6 `AAAA` records). `api.github.com` has 2 dots, which is fewer than 5, so the resolver tries **all 3 search suffixes first**, gets 3 × `NXDOMAIN` ("no such name"), and only then asks for the real name.

Compare an in-cluster short name:

```bash
kubectl exec pod-a -- curl -s -o /dev/null kitchen
hubble observe --from-pod default/pod-a --protocol dns --last 2
```

```text
pod-a -> coredns:53 dns-request proxy FORWARDED (DNS Query kitchen.default.svc.cluster.local. A)
```

**1 query.** The first suffix hits. That's why Kubernetes picked `ndots:5`: it makes short in-cluster names fast — at the cost of external names.

### Why should you care?

A busy app calling an external API 1,000 times/second can send **4,000+** DNS queries/second to CoreDNS. Results: higher latency, overloaded CoreDNS, and (on some kernels) the famous **5-second DNS timeouts** caused by UDP packet races.

### Three fixes

**Fix 1 — Write fully qualified names with a trailing dot** (`api.github.com.`). Exact name, no search. Works, but looks weird in configs and breaks some TLS libraries.

**Fix 2 — Lower `ndots` for that Pod:**

```bash
kubectl apply -f 06-dns-coredns/manifests/ndots-fixed-pod.yaml
kubectl wait --for=condition=Ready pod/dns-fixed
kubectl exec dns-fixed -- cat /etc/resolv.conf | grep options
kubectl exec dns-fixed -- curl -s -o /dev/null --max-time 3 http://api.github.com
hubble observe --from-pod default/dns-fixed --protocol dns --last 4
```

```text
options ndots:2
dns-fixed -> coredns:53 dns-request proxy FORWARDED (DNS Query api.github.com. A)
```

**1 query instead of 4.** `api.github.com` has 2 dots ≥ `ndots:2`, so it's tried as-is first. Short names like `kitchen` still use the search list. (Careful: `kitchen.default` has 1 dot, so it still works; but with `ndots:1` it would first try the internet!)

**Fix 3 — NodeLocal DNSCache**: a DNS cache on every node that absorbs repeated queries. Recommended for big clusters.

---

## Part 4 — Headless Services: "give me ALL the cooks' numbers"

A normal Service hides Pods behind **one** virtual IP. A **headless** Service (`clusterIP: None`) has **no virtual IP**: DNS answers with **every ready Pod IP**, and the client decides.

```bash
kubectl apply -f 06-dns-coredns/manifests/kitchen-headless.yaml
kubectl get svc kitchen kitchen-headless
```

```text
NAME               TYPE        CLUSTER-IP     EXTERNAL-IP   PORT(S)   AGE
kitchen            ClusterIP   10.96.143.30   <none>        80/TCP    20m
kitchen-headless   ClusterIP   None           <none>        80/TCP    3s
```

```bash
kubectl exec pod-a -- dig +short kitchen.default.svc.cluster.local
kubectl exec pod-a -- dig +short kitchen-headless.default.svc.cluster.local
```

```text
10.96.143.30

10.244.1.94
10.244.2.96
10.244.1.149
```

Same Pods, two styles:

| | `kitchen` (ClusterIP) | `kitchen-headless` (headless) |
|---|---|---|
| DNS answer | 1 virtual IP | All ready Pod IPs |
| Who load-balances? | Cilium eBPF, per connection | The **client** (or nobody) |
| Pod changes | Invisible to the client | Client must re-resolve (DNS TTL 30 s) |
| Used by | Almost everything | StatefulSets, databases, gRPC client-side LB, Kafka |

Delete a kitchen Pod and query again: the list changes. A **not-ready** Pod is left out of the answer, just like with normal Services.

---

## Part 5 — StatefulSets: Pods with permanent names 🏷️

Databases and clusters (Postgres, Kafka, etcd) need to say "**I am replica 1**, my peers are replicas 0 and 2". Deployment Pods have random names (`kitchen-59dcddf65b-nl789`); **StatefulSet** Pods get **ordered, stable names**.

Read [`manifests/ovens-statefulset.yaml`](./manifests/ovens-statefulset.yaml): a headless Service `oven` + a StatefulSet `oven` with `serviceName: oven`.

```bash
kubectl apply -f 06-dns-coredns/manifests/ovens-statefulset.yaml
kubectl rollout status statefulset/oven
kubectl get pods -l app=oven -o wide
```

```text
NAME     READY   STATUS    RESTARTS   AGE   IP            NODE
oven-0   1/1     Running   0          30s   10.244.2.43   k8s-networking-worker
oven-1   1/1     Running   0          20s   10.244.1.59   k8s-networking-worker2
oven-2   1/1     Running   0          10s   10.244.2.76   k8s-networking-worker
```

Pods are created **in order** (0, then 1, then 2) and each gets its own DNS record: `<pod>.<service>.<namespace>.svc.cluster.local`.

```bash
kubectl exec pod-a -- dig +short oven-1.oven.default.svc.cluster.local
```

```text
10.244.1.59
```

### 💥 Kill oven-1

```bash
kubectl delete pod oven-1
kubectl wait --for=condition=Ready pod/oven-1
kubectl get pod oven-1 -o wide
kubectl exec pod-a -- dig +short oven-1.oven.default.svc.cluster.local
```

The new Pod has the **same name** (`oven-1`) and the DNS name `oven-1.oven` now points to its **new IP**. Anyone using the **name** never notices. (With storage, it would also get **its own disk** back via `volumeClaimTemplates`.)

> 🔑 **Lesson of Modules 04–06 in one line:** never use Pod IPs; use a **Service name**, or a **StatefulSet Pod name** when you need a specific replica.

### SRV records: names *and* ports

Named ports on a headless Service create **SRV records** (`_<port-name>._<protocol>.<service>...`), which tell clients the port too:

```bash
kubectl exec pod-a -- dig +short SRV _http._tcp.oven.default.svc.cluster.local
```

```text
0 33 80 oven-0.oven.default.svc.cluster.local.
0 33 80 oven-2.oven.default.svc.cluster.local.
0 33 80 oven-1.oven.default.svc.cluster.local.
```

Format: `priority weight port target`. Each oven gets 33 % weight, on port 80.

---

## Part 6 — Other DNS records you'll meet

| Query | Answer |
|---|---|
| `kitchen.default.svc.cluster.local` | A record → ClusterIP |
| `kitchen-headless.default.svc.cluster.local` | A records → every ready Pod IP |
| `oven-1.oven.default.svc.cluster.local` | A record → that Pod's IP |
| `pizza-recipes.default.svc.cluster.local` (ExternalName) | CNAME → `example.com` |
| `10-244-1-94.default.pod.cluster.local` | A record → `10.244.1.94` (the `pods insecure` option) |
| `_http._tcp.oven.default.svc.cluster.local` | SRV records |

Reverse lookup works too:

```bash
SVC_IP=$(kubectl get svc kitchen -o jsonpath='{.spec.clusterIP}')   # the kitchen Service's ClusterIP
kubectl exec pod-a -- dig +short -x $SVC_IP
```

```text
kitchen.default.svc.cluster.local.
```

### Pod `dnsPolicy` options

| `dnsPolicy` | resolv.conf comes from | When to use |
|---|---|---|
| `ClusterFirst` (default) | CoreDNS + search list | Normal Pods |
| `ClusterFirstWithHostNet` | CoreDNS | `hostNetwork: true` Pods that still need cluster names |
| `Default` | The **node's** resolv.conf | Pods that only need internet names (CoreDNS itself uses this!) |
| `None` | Only your `dnsConfig` | Full manual control |

---

## Part 7 — Debugging DNS like a pro

```bash
# 1. Is CoreDNS up?
kubectl -n kube-system get pods -l k8s-app=kube-dns

# 2. Can the Pod reach it? (IP vs name tells you a lot)
kubectl exec pod-a -- dig +short @10.96.0.10 kitchen.default.svc.cluster.local

# 3. What is CoreDNS saying?
kubectl -n kube-system logs -l k8s-app=kube-dns --tail=20

# 4. See every query and answer (and whether a policy DROPPED it)
hubble observe --protocol dns --last 20
hubble observe --to-label k8s-app=kube-dns --verdict DROPPED
```

| Symptom | Likely cause |
|---|---|
| By **IP** works, by **name** fails | DNS blocked (egress NetworkPolicy forgot port 53 — Module 12, incident 3) or CoreDNS down |
| `NXDOMAIN` for a Service | Wrong namespace (use `svc.ns`), typo, or the Service doesn't exist |
| Name resolves but connection fails | Not a DNS problem: check endpoints/targetPort (Module 05, 12) |
| Random 5 s delays | ndots amplification / conntrack races: lower ndots, NodeLocal DNSCache |

Turn on CoreDNS query logging temporarily by adding `log` to the Corefile (`kubectl -n kube-system edit cm coredns`), and remove it afterwards — it's noisy.

---

## Clean up

```bash
kubectl delete -f 06-dns-coredns/manifests/ndots-fixed-pod.yaml \
               -f 06-dns-coredns/manifests/ovens-statefulset.yaml \
               -f 06-dns-coredns/manifests/kitchen-headless.yaml
```

Keep `dns-visibility` if you like watching DNS in Hubble (Module 08 uses it), or remove it with `kubectl delete -f 06-dns-coredns/manifests/dns-visibility.yaml`.

---

## ✅ Recap

- **CoreDNS** is a normal Deployment behind the `kube-dns` Service (`10.96.0.10`); kubelet writes it into every Pod's `resolv.conf`.
- Service names: `<svc>.<ns>.svc.cluster.local`. Short names work thanks to **search domains**.
- **`ndots:5`** makes external names cost 4+ queries. Fix with a trailing dot, a lower `ndots`, or NodeLocal DNSCache.
- **Headless** Services return Pod IPs; **StatefulSets** add stable per-Pod names that survive restarts.
- **Hubble** shows every DNS query, answer and drop.

<details>
<summary><b>🧠 Quiz (click to see answers)</b></summary>

1. **A Pod in namespace `shop` calls `http://kitchen` but kitchen lives in `default`. What happens?** It looks up `kitchen.shop.svc.cluster.local` → NXDOMAIN. Use `kitchen.default`.
2. **How many queries does `example.com` cost with `ndots:5`?** Up to 4 per record type (3 search suffixes + the real name).
3. **Why must a StatefulSet's Service be headless?** Per-Pod DNS records (`oven-1.oven`) only exist for headless Services.
4. **Can you `curl` a headless Service name?** Yes; you get one of the Pod IPs (order shuffled), but there's no eBPF load balancing and no failover per connection.
5. **What `dnsPolicy` does CoreDNS itself use, and why?** `Default`: it can't ask itself for upstream names.

</details>

---

**Next →** [Module 07: eBPF Mastery — From "What Is It?" to Rewriting Packets in the Kernel](../07-ebpf-mastery/README.md)
