# Module 05 — Services: One Stable Address for Ever-Changing Pods

> **Goal:** fix every disaster from Module 04 with a **Service**, then open the hood: where does the Service IP live (spoiler: nowhere), how does traffic get load-balanced across Pods, what happens with **1 replica vs 3 replicas** when Pods die, and how do **ClusterIP, NodePort, LoadBalancer, ExternalName and Headless** Services differ. All hands-on.

![A Service in front of changing Pods](../docs/images/service-clusterip.svg)

> 📥 **Landed here directly?** Get the course code first; every command below runs from the repository root:
>
> ```bash
> git clone https://github.com/vellankikoti/k8s-networking-zero-to-hero.git
> cd k8s-networking-zero-to-hero
> ```
>
> No cluster yet? Build it in [Module 00](../00-setup/README.md): install each tool by hand (Step 1), then create the cluster (Steps 2–6). Already know how? `./scripts/setup-cluster.sh` does Steps 3–5 in one go.

---

> 🎬 **See it move first:** [How a Service IP works](https://network.learnk8s.in/animations/#service) · [From your laptop to a Pod (NodePort)](https://network.learnk8s.in/animations/#nodeport). Step through the packet's journey and watch its headers change, then come back and prove it here. (Offline: open `docs/animations/index.html` from your clone.)

## What you will learn

- [ ] How a **Service** gives a stable name + IP in front of changing Pods
- [ ] **EndpointSlices**: the live list of Pods behind a Service
- [ ] Why the **ClusterIP is virtual** (you can't even ping it!) and how it still works
- [ ] **kube-proxy (iptables)** vs **Cilium eBPF** load balancing
- [ ] Exactly what happens when a Pod dies with **1 replica** vs **3 replicas**
- [ ] **Readiness probes**: how unhealthy Pods are taken out of rotation
- [ ] **Session affinity**, **`port` vs `targetPort` vs `nodePort`**
- [ ] Every Service type: **ClusterIP, NodePort, LoadBalancer, ExternalName, Headless**
- [ ] **`externalTrafficPolicy`**: `Cluster` vs `Local`, and the trap inside `Local`

---

## The story: the restaurant's main phone number ☎️

Smart pizza chains don't give customers each cook's personal number. They publish **one main number** (the **Service**). Calls go to a **switchboard** that knows which cooks are on shift right now (**EndpointSlice**) and forwards each call to one of them (**load balancing**). Cooks come and go; the main number never changes.

| Pizza world | Kubernetes |
|---|---|
| Main number `kitchen` / `10.96.143.30` | Service name + **ClusterIP** |
| "Ring every cook wearing a *kitchen* badge" | Service **selector** `app: kitchen` |
| The whiteboard of cooks on shift | **EndpointSlice** |
| A cook who says "not ready yet" | Pod failing its **readiness probe** |
| The switchboard operator | **Cilium eBPF** (or kube-proxy) |

---

## 🎙️ Watch it live

> 🧭 **See it as an animation:** [Network Explorer, Lesson 2: NodePort](https://network.learnk8s.in/explorer/?lesson=nodeport) follows a real request through this module's idea, hop by hop.

> 🧭 **See this module as an animation first:** the [Network Explorer](https://network.learnk8s.in/explorer/) follows one request through the cluster (step 4, the Service IP that doesn't exist).

Keep the **live network console** open next to your terminal while you do this module: run `./scripts/visual-lab.sh up` from the course folder and open <http://localhost:8080> ([what it is](../big-picture/README.md#stop-0-build-the-lab-5-minutes)). Every connection your commands cause shows up there as one plain-English line. Press **— mark —** before a command to see exactly what *that* command did.

- Every connection to a kitchen Pod says `(a Pod of Service 'kitchen')`. Watch the **Pod name change** from call to call: that's the Service load balancing. Four calls in a row, real output:

```text
12:14:11  📦 pod-a ⇄ 🍽️ kitchen-qq54k   💬 GET http://kitchen/ → ✅ 200 in 1 ms
12:14:11  📦 pod-a ⇄ 🍽️ kitchen-qq54k   💬 GET http://kitchen/ → ✅ 200 in 2 ms
12:14:11  📦 pod-a ⇄ 🍽️ kitchen-flgdx   💬 GET http://kitchen/ → ✅ 200 in 2 ms
12:14:11  📦 pod-a ⇄ 🍽️ kitchen-flgdx   💬 GET http://kitchen/ → ✅ 200 in 1 ms
```

- Scale to 1 replica: every line names the **same** Pod. Delete it: a few lines later, a **new** name appears.
- The shop calls the kitchen every second; the console folds that into one `🔁 … ×10 more` line every 10 seconds, so your own commands stay easy to spot.

---

## Before you start

You need the kitchen and pizza-shop from Module 04 (the shop is probably broken right now — perfect):

```bash
kubectl apply -f 04-why-pod-ips-break/manifests/
kubectl scale deploy/kitchen --replicas=1
kubectl rollout status deploy/kitchen
```

Keep a second terminal open with the order screen (re-run it whenever the shop Pod is replaced):

<!-- test: timeout 20 -->
```bash
kubectl logs -f deploy/pizza-shop
```

Start Hubble's connection (it lets the `hubble` command see flows; harmless if it's already running from an earlier module):

```bash
cilium hubble port-forward &      # Hubble Relay on localhost:4245
sleep 3                           # give it a moment to start listening
hubble status
```

---

## Part 1 — The fix: one Service, one command

Read [`manifests/kitchen-clusterip.yaml`](./manifests/kitchen-clusterip.yaml), then create it:

```bash
kubectl apply -f 05-services/manifests/kitchen-clusterip.yaml
kubectl get service kitchen
```

```text
NAME      TYPE        CLUSTER-IP     EXTERNAL-IP   PORT(S)   AGE
kitchen   ClusterIP   10.96.143.30   <none>        80/TCP    3s
```

Now point the shop at the **name** `kitchen` instead of a Pod IP:

<!-- test: timeout 120 -->
```bash
kubectl set env deploy/pizza-shop KITCHEN_URL=http://kitchen
kubectl rollout status deploy/pizza-shop
kubectl logs -f deploy/pizza-shop
```

```text
✅ 03:34:25 order cooked by kitchen-59dcddf65b-nl789
✅ 03:34:26 order cooked by kitchen-59dcddf65b-nl789
```

`kitchen` is resolved by **DNS** (CoreDNS, Module 06) to the Service's ClusterIP `10.96.143.30`. That IP **never changes** for the life of the Service.

---

## Part 2 — Try to break it again (1 replica)

### 💥 Delete the only kitchen Pod

```bash
kubectl delete pod -l app=kitchen
```

Watch the order screen closely:

```text
✅ 03:34:26 order cooked by kitchen-59dcddf65b-nl789
❌ 03:34:27 kitchen unreachable at http://kitchen
✅ 03:34:28 order cooked by kitchen-59dcddf65b-b2kqb
✅ 03:34:29 order cooked by kitchen-59dcddf65b-b2kqb
```

Notice three things:

1. **One** order failed (for about a second), not all of them forever.
2. It recovered **by itself**. You changed nothing.
3. The cook's name changed (`...nl789` → `...b2kqb`): a **brand-new Pod with a brand-new IP** is serving, through the **same** Service address.

### 🤔 What happened in that second? (the 1-replica timeline)

| Time | What happens |
|---|---|
| t=0 | You delete the Pod. It goes into `Terminating`. Kubernetes **removes it from the EndpointSlice** right away. |
| t≈0 | Cilium sees the EndpointSlice change and **deletes that backend from the eBPF load-balancer map**. The Service now has **zero** backends. |
| t≈0 | The Deployment's ReplicaSet notices "I want 1, I have 0" and **creates a new Pod**. |
| t≈0–1s | The new Pod gets a network namespace, a new IP, and its container starts. Requests in this window fail: *nobody is on shift*. |
| t≈1s | The new Pod is **Ready** → added to the EndpointSlice → Cilium adds it to the eBPF map. Traffic flows again. |

So **with 1 replica, a Service gives you automatic recovery but not zero downtime**. The gap is "how long a new Pod takes to become ready" — 1 second for this tiny app, maybe 30+ seconds for a big Java app.

### 💥 A rollout with 1 replica

```bash
kubectl rollout restart deploy/kitchen
kubectl rollout status deploy/kitchen
```

Usually **no errors** at all! A rolling update first **creates the new Pod**, waits until it's **Ready**, adds it to the Service, and only **then** removes the old one (the default strategy allows 1 extra Pod during updates, `maxSurge: 25%` rounded up). Compare that with Module 04, where every rollout was an outage.

---

## Part 3 — 3 replicas: load balancing and zero-downtime failover

```bash
kubectl scale deploy/kitchen --replicas=3
kubectl rollout status deploy/kitchen
kubectl get pods -l app=kitchen -o wide
```

### Watch the load being shared

On the order screen, the cook's name now changes between orders:

```text
✅ 03:37:40 order cooked by kitchen-59dcddf65b-hbmrw
✅ 03:37:41 order cooked by kitchen-59dcddf65b-vq9ch
✅ 03:37:42 order cooked by kitchen-59dcddf65b-b2kqb
✅ 03:37:43 order cooked by kitchen-59dcddf65b-vq9ch
```

Count it properly with 30 quick requests from `pod-a`:

```bash
kubectl exec pod-a -- sh -c 'for i in $(seq 1 30); do curl -s kitchen | grep Hostname; done | sort | uniq -c'
```

```text
     13 Hostname: kitchen-59dcddf65b-8plzm
      6 Hostname: kitchen-59dcddf65b-929pc
     11 Hostname: kitchen-59dcddf65b-nbsgb
```

Each **new connection** picks a backend at random. Over many requests it evens out.

> ⚠️ **Load balancing is per connection, not per request.** An app that opens one long-lived connection (HTTP/2, gRPC, database pools) sticks to **one** Pod for the life of that connection. Fixing that needs a Layer-7 proxy — an ingress (Module 10) or a service mesh (Module 11).

### 💥 Kill a cook during service

```bash
kubectl delete pod $(kubectl get pod -l app=kitchen -o jsonpath='{.items[0].metadata.name}')
```

Order screen:

```text
✅ 03:38:02 order cooked by kitchen-59dcddf65b-vq9ch
✅ 03:38:03 order cooked by kitchen-59dcddf65b-mj5k5
✅ 03:38:04 order cooked by kitchen-59dcddf65b-vq9ch
✅ 03:38:05 order cooked by kitchen-59dcddf65b-hbmrw   <- the replacement joined
```

**Zero failed orders.** The dying Pod was removed from the EndpointSlice instantly, the other two kept cooking, and the replacement joined when ready.

| | Pod IP (Module 04) | Service, 1 replica | Service, 3 replicas |
|---|---|---|---|
| Pod deleted | ❌ outage forever | ⚠️ ~1 s blip, self-heals | ✅ no errors |
| Rollout | ❌ outage forever | ✅ usually no errors | ✅ no errors |
| Load spread | ❌ one Pod | — | ✅ all Pods |
| Node failure | ❌ outage forever | ⚠️ outage until rescheduled | ✅ if replicas are on different nodes |

> 💡 **Production rule of thumb:** at least **2–3 replicas**, spread across nodes (`topologySpreadConstraints`), with **readiness probes** and a **PodDisruptionBudget**.

---

## Part 4 — Under the hood: why does a "fake" IP work?

### EndpointSlices: the whiteboard of who's on shift

```bash
kubectl get endpointslices -l kubernetes.io/service-name=kitchen -o wide
```

```text
NAME            ADDRESSTYPE   PORTS   ENDPOINTS                                AGE
kitchen-z8s4p   IPv4          80      10.244.1.173,10.244.2.153,10.244.2.121   5m
```

Watch it update live in a third terminal while you delete Pods:

<!-- test: timeout 15 -->
```bash
kubectl get endpointslices -l kubernetes.io/service-name=kitchen -w
```

The **EndpointSlice controller** (in the control plane) watches every Pod matching the selector `app=kitchen`. Each Pod's IP, readiness, node and zone goes into the slice (big Services are split into many slices of up to 100 endpoints each — that's why they're called *slices*).

### The ClusterIP lives nowhere

<!-- test: fails -->
```bash
SVC_IP=$(kubectl get svc kitchen -o jsonpath='{.spec.clusterIP}')
kubectl exec pod-a -- ping -c2 -W1 $SVC_IP
```

```text
2 packets transmitted, 0 received, 100% packet loss
```

You can't ping it. Look for it on any interface — in a Pod or on a node:

```bash
SVC_IP=$(kubectl get svc kitchen -o jsonpath='{.spec.clusterIP}')
kubectl exec pod-a -- ip addr | grep -q $SVC_IP && echo "pod-a: found it" || echo "pod-a: no interface has $SVC_IP"
docker exec k8s-networking-worker ip addr | grep -q $SVC_IP && echo "node: found it" || echo "node: no interface has $SVC_IP"
```

**No interface anywhere owns `10.96.143.30`.** It is a **virtual IP**: a key in a lookup table. Only `IP + port` combinations defined in the Service (`10.96.143.30:80/TCP`) exist. ICMP (ping) has no port, so nothing answers.

### Where the magic happens: the eBPF load-balancer map

Ask Cilium on the `worker` node:

```bash
CILIUM_WORKER=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o name)
kubectl -n kube-system exec $CILIUM_WORKER -c cilium-agent -- cilium-dbg service list
```

```text
ID   Frontend              Service Type   Backend
52   10.96.143.30:80/TCP   ClusterIP      1 => 10.244.2.121:80/TCP (active)
                                          2 => 10.244.2.153:80/TCP (active)
                                          3 => 10.244.1.173:80/TCP (active)
```

And the raw BPF map in the kernel:

```bash
CILIUM_WORKER=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o name)
SVC_IP=$(kubectl get svc kitchen -o jsonpath='{.spec.clusterIP}')
kubectl -n kube-system exec $CILIUM_WORKER -c cilium-agent -- cilium-dbg bpf lb list | grep -A3 $SVC_IP
```

When `pod-a` sends a packet to `10.96.143.30:80`:

1. The packet hits the eBPF program on `pod-a`'s `lxc` device.
2. eBPF looks up `10.96.143.30:80/TCP` in the **LB map** → 3 backends. Picks one (random for a new connection).
3. It **rewrites the destination** to that Pod's IP (DNAT), remembers the choice in the **connection-tracking map**, and forwards it (same node: redirect; other node: VXLAN).
4. The reply comes back and eBPF **rewrites the source** back to `10.96.143.30`, so the client never notices.

Watch what Hubble sees: the client asked for the Service, but the flow goes to a **specific Pod**:

```bash
kubectl exec pod-a -- curl -s -o /dev/null kitchen
hubble observe --from-pod default/pod-a --to-label app=kitchen --last 3
```

### kube-proxy (iptables) vs Cilium eBPF

Classic Kubernetes runs **kube-proxy** on every node, which writes `iptables` rules for every Service and every endpoint. Our cluster has none:

```bash
docker exec k8s-networking-worker sh -c 'iptables-save | grep KUBE-SVC | wc -l'
```

```text
0
```

| | kube-proxy + iptables | Cilium eBPF |
|---|---|---|
| Data structure | Long chains of rules, checked **one by one** | **Hash maps**: one lookup |
| Cost per new connection | Grows with number of Services (**O(n)**) | Constant (**O(1)**) |
| Pod change in a 5,000-Service cluster | Rewrite big parts of the ruleset | Update one map entry |
| Visibility | Hard to debug (`iptables -L -n -v`...) | `cilium-dbg service list`, Hubble |

> 📞 kube-proxy is an operator reading a 10,000-page phone book from page 1 for every call. eBPF is speed-dial.

**Socket-level load balancing (bonus):** Cilium can do the Service → Pod translation even earlier, at the `connect()` system call, so packets are born with the Pod IP already. We restricted that to the node's own namespace (`socketLB.hostNamespaceOnly=true`) because Linkerd's proxy (Module 11) needs to see the original Service IP inside Pods.

---

## Part 5 — Readiness probes: benching a sick cook 🤒

A Pod that is `Running` isn't necessarily ready to serve (warming caches, connecting to a database, overloaded). A **readiness probe** lets Kubernetes ask the app *"are you OK?"*; if not, the Pod is **removed from the Service** (but **not** restarted).

Apply the kitchen with a readiness probe on `/health` (every 2 s):

```bash
kubectl apply -f 05-services/manifests/kitchen-readiness.yaml
kubectl rollout status deploy/kitchen
```

`whoami` has a trick: `POST /health` with a status code makes its health check return that code. Make one cook sick:

```bash
SICK=$(kubectl get pod -l app=kitchen --sort-by=.metadata.creationTimestamp -o jsonpath='{.items[-1:].metadata.name}')   # the newest cook
SICK_IP=$(kubectl get pod $SICK -o jsonpath='{.status.podIP}')
kubectl exec pod-a -- curl -s -X POST -d 500 http://$SICK_IP/health
sleep 4
kubectl get pods -l app=kitchen
```

```text
NAME                       READY   STATUS    RESTARTS   AGE
kitchen-7b47984778-44zt2   0/1     Running   0          2m
kitchen-7b47984778-56479   1/1     Running   0          2m
kitchen-7b47984778-q494s   1/1     Running   0          2m
```

`0/1` = running but **not ready**. Check the whiteboard:

```bash
kubectl get endpointslices -l kubernetes.io/service-name=kitchen \
  -o jsonpath='{range .items[0].endpoints[*]}{.addresses[0]} ready={.conditions.ready}{"\n"}{end}'
```

```text
10.244.1.133 ready=false
10.244.2.96 ready=true
10.244.1.149 ready=true
```

The order screen shows **only the two healthy cooks**, and **no errors**. Heal the sick cook:

```bash
SICK=$(kubectl get pod -l app=kitchen --sort-by=.metadata.creationTimestamp -o jsonpath='{.items[-1:].metadata.name}')   # the newest cook
SICK_IP=$(kubectl get pod $SICK -o jsonpath='{.status.podIP}')
kubectl exec pod-a -- curl -s -X POST -d 200 http://$SICK_IP/health
sleep 4                                   # the readiness probe runs every 2 s
kubectl get pods -l app=kitchen
```

All three are `1/1` again: the cook is back in rotation.

| Probe | Question | On failure |
|---|---|---|
| **readinessProbe** | "Can you take traffic now?" | Removed from Service endpoints (not restarted) |
| **livenessProbe** | "Are you stuck/dead?" | Container **restarted** |
| **startupProbe** | "Have you finished booting?" | Other probes wait until it passes |

---

## Part 6 — Session affinity: "I want the same cook"

By default each connection can go to any Pod. `sessionAffinity: ClientIP` pins a client (by source IP) to one Pod:

```bash
kubectl patch svc kitchen -p '{"spec":{"sessionAffinity":"ClientIP"}}'
kubectl exec pod-a -- sh -c 'for i in $(seq 10); do curl -s kitchen | grep Hostname; done | sort | uniq -c'
```

```text
     10 Hostname: kitchen-7b47984778-56479
```

Turn it off again:

```bash
kubectl patch svc kitchen -p '{"spec":{"sessionAffinity":"None"}}'
```

> Use affinity sparingly: it can create hot spots. Real stickiness (cookies, headers) is a Layer-7 job (Module 10).

---

## Part 7 — The four port numbers (everybody mixes them up)

```yaml
# In the Pod
containers:
  - ports:
      - containerPort: 80        # (1) where the app listens. Informational!
# In the Service
ports:
  - port: 80                     # (2) what clients call:  kitchen:80
    targetPort: 80               # (3) where traffic is sent on the Pod
    nodePort: 31100              # (4) NodePort/LoadBalancer only: port on every node
```

| Port | Lives on | Must match |
|---|---|---|
| `containerPort` | Pod spec | Documentation only. Traffic works even if you omit it. |
| `port` | Service | What clients use |
| `targetPort` | Service | **The port the app really listens on** (most common bug when wrong! See Module 12, incident 2) |
| `nodePort` | Service | 30000–32767, opened on **every** node |

`targetPort` can also be a **name** (`targetPort: http`) that refers to a named `containerPort` — handy when different versions listen on different ports.

---

## Part 8 — The whole Service family

![Service types](../docs/images/service-types.svg)

### ClusterIP (default) — inside the cluster only

What we've been using. Reachable only from Pods and nodes.

### NodePort — a door on every node

```bash
kubectl apply -f 05-services/manifests/kitchen-nodeport.yaml
kubectl get svc kitchen-nodeport
```

```text
NAME               TYPE       CLUSTER-IP     EXTERNAL-IP   PORT(S)        AGE
kitchen-nodeport   NodePort   10.96.12.200   <none>        80:31100/TCP   3s
```

Port **31100** is now open on **every** node. `kind-config.yaml` maps it to your laptop:

```bash
curl -s localhost:31100 | grep -E "Hostname|RemoteAddr"
```

Every node works, even the control-plane (no kitchen Pod there!). On Linux you can call the node IPs directly; on macOS/Windows use a container on the `kind` network:

```bash
for n in k8s-networking-control-plane k8s-networking-worker k8s-networking-worker2; do
  IP=$(docker inspect -f '{{.NetworkSettings.Networks.kind.IPAddress}}' $n)
  echo -n "$n ($IP:31100) -> "
  docker run --rm --network kind nicolaka/netshoot curl -s --max-time 3 $IP:31100 | grep Hostname
done
```

### `externalTrafficPolicy`: Cluster vs Local

![externalTrafficPolicy](../docs/images/external-traffic-policy.svg)

Look at `RemoteAddr` in the answer from the control-plane node:

```bash
curl -s localhost:31100 | grep RemoteAddr
```

```text
RemoteAddr: 10.244.0.56:58264
```

That's **not** you. With the default **`Cluster`** policy, the control-plane node (which has no kitchen Pod) forwards your request to a Pod on another node and **SNATs** it (replaces your IP with its own), so the reply comes back through it. Works everywhere, but the app **loses the real client IP** (bad for logs, rate limiting, geo-IP).

Switch to **`Local`**:

```bash
kubectl patch svc kitchen-nodeport -p '{"spec":{"externalTrafficPolicy":"Local"}}'
```

Now call each node:

```bash
for n in k8s-networking-control-plane k8s-networking-worker k8s-networking-worker2; do
  IP=$(docker inspect -f '{{.NetworkSettings.Networks.kind.IPAddress}}' $n)
  echo -n "$n -> "
  docker run --rm --network kind nicolaka/netshoot curl -s --max-time 3 $IP:31100 | grep RemoteAddr || echo "NO ANSWER"
done
```

```text
k8s-networking-control-plane -> NO ANSWER
k8s-networking-worker -> RemoteAddr: 172.18.0.5:41710
k8s-networking-worker2 -> RemoteAddr: 172.18.0.5:42586
```

- Nodes **with** a kitchen Pod: the **real client IP** is preserved and there's no extra hop. 🎉
- The node **without** a Pod: traffic is **dropped**. And guess which node `localhost:31100` goes to? The control-plane:

```bash
curl -s --max-time 3 localhost:31100 || echo "💥 blackhole!"
```

> 🔥 **Real-world trap:** with `Local`, your cloud load balancer must health-check nodes and only send traffic to nodes that have Pods (cloud LBs do this automatically via `healthCheckNodePort`). Hand-built setups often forget, and a random subset of requests disappears.

Set it back:

```bash
kubectl patch svc kitchen-nodeport -p '{"spec":{"externalTrafficPolicy":"Cluster"}}'
```

### LoadBalancer — a real external IP

In the cloud, `type: LoadBalancer` makes AWS/GCP/Azure create a load balancer with a public IP. On kind, **Cilium LB IPAM** hands out an IP from the pool you created in Module 00, and **L2 announcements** make Cilium answer ARP for it on the Docker network:

<!-- test: timeout 60 -->
```bash
kubectl get ciliumloadbalancerippools          # created in Module 00
kubectl apply -f 05-services/manifests/kitchen-loadbalancer.yaml
kubectl get svc kitchen-lb -w                  # wait for EXTERNAL-IP, then Ctrl-C
```

```text
NAME         TYPE           CLUSTER-IP     EXTERNAL-IP      PORT(S)        AGE
kitchen-lb   LoadBalancer   10.96.90.157   172.18.255.200   80:30198/TCP   6s
```

Call it like an external customer:

```bash
LB_IP=$(kubectl get svc kitchen-lb -o jsonpath='{.status.loadBalancer.ingress[0].ip}')
curl -s http://$LB_IP | grep Hostname                                         # Linux
docker run --rm --network kind nicolaka/netshoot curl -s http://$LB_IP | grep Hostname   # any OS
```

Which node is answering ARP for that IP right now? A Kubernetes **Lease** elects one:

```bash
kubectl -n kube-system get leases | grep l2announce
```

Notice `80:30198/TCP`: **a LoadBalancer Service is also a NodePort Service, which is also a ClusterIP Service.** Each type builds on the previous one.

### ExternalName — just a DNS nickname

```bash
kubectl apply -f 05-services/manifests/externalname.yaml
kubectl get svc pizza-recipes
kubectl exec pod-a -- dig +short pizza-recipes.default.svc.cluster.local
```

```text
NAME            TYPE           CLUSTER-IP   EXTERNAL-IP   PORT(S)   AGE
pizza-recipes   ExternalName   <none>       example.com   <none>    3s
example.com.
```

No ClusterIP, no proxying, no ports: DNS answers with a **CNAME** to `example.com`. Use it to give an external database an in-cluster name today and swap it for a real in-cluster Service tomorrow — without changing app config.

### Headless — no virtual IP at all

`clusterIP: None`: DNS returns **every Pod IP** instead of one virtual IP. Used by StatefulSets and client-side load balancers. Covered hands-on in Module 06.

### Summary table

| Type | Reachable from | Gets | Typical use |
|---|---|---|---|
| **ClusterIP** | Inside the cluster | Virtual IP + DNS name | Service-to-service traffic (90% of Services) |
| **NodePort** | Anything that reaches a node | ClusterIP + port 30000–32767 on every node | Simple external access, behind your own LB |
| **LoadBalancer** | Outside world | NodePort + external IP from cloud/Cilium | Public entry point (usually for an ingress gateway) |
| **ExternalName** | Inside the cluster | DNS CNAME only | Alias for an external service |
| **Headless** | Inside the cluster | DNS A records for each Pod | StatefulSets, client-side load balancing |

---

## Clean up (keep the kitchen!)

```bash
kubectl delete -f 05-services/manifests/kitchen-nodeport.yaml \
               -f 05-services/manifests/kitchen-loadbalancer.yaml \
               -f 05-services/manifests/externalname.yaml
```

Keep `kitchen` (3 replicas + Service), `pizza-shop` and `pod-a/b/c`: we use them in the next modules.

---

## ✅ Recap

- A **Service** = stable **name** + **virtual IP** + a **selector**. The **EndpointSlice** tracks ready Pods.
- The **ClusterIP is virtual**: no interface owns it; eBPF translates `ServiceIP:port → PodIP:port` per connection.
- **1 replica** + Service: self-healing with a short gap. **3 replicas**: zero-downtime failover and load sharing.
- **Readiness probes** remove unhealthy Pods from rotation without restarting them.
- Types: **ClusterIP ⊂ NodePort ⊂ LoadBalancer**, plus **ExternalName** (DNS alias) and **Headless** (no VIP).
- **`externalTrafficPolicy: Local`** keeps the client IP but drops traffic on nodes without Pods.

<details>
<summary><b>🧠 Quiz (click to see answers)</b></summary>

1. **You can't ping a ClusterIP. Is the Service broken?** No. ClusterIPs only answer on their defined ports; ICMP isn't proxied.
2. **3 replicas, one Pod fails its readiness probe. What happens to it?** It stays running but is removed from the EndpointSlice → gets no traffic.
3. **Your app logs show every request from `10.244.0.x` instead of real users. Why?** `externalTrafficPolicy: Cluster` SNATs traffic forwarded between nodes. Use `Local` (with care).
4. **A gRPC client always hits the same Pod. Bug?** No: Service LB is per connection; one long-lived HTTP/2 connection = one Pod. Use L7 load balancing.
5. **The Service selector is `app: kitchen` but Pods are labeled `app: kitchen-v2`. What do you see?** An EndpointSlice with no endpoints; connections fail.

</details>

---

**Next →** [Module 06: DNS — CoreDNS, Headless Services and the ndots:5 Trap](../06-dns-coredns/README.md)
