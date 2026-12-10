# Module 02 — Pod Networking: eth0, IPs, Routes and the Secret Life of a Pod

> **Goal:** create Pods, find their IPs, and follow the virtual cable from a Pod's `eth0` all the way to the node. You'll see with your own eyes everything you built by hand in Module 01 — but done automatically by Kubernetes and Cilium.

![Anatomy of a Pod's network](../docs/images/pod-anatomy.svg)

---

## What you will learn

- [ ] How a Pod gets its IP, and where that IP comes from (**IPAM**, **Pod CIDR**)
- [ ] What's inside a Pod: `lo`, `eth0`, routes, ARP — and why the IP is a `/32`
- [ ] What the **`pause` container** is and why every Pod has one
- [ ] How containers in **one Pod share one network** (and fight over ports)
- [ ] How to find the **node side** of a Pod's cable (`lxc…`) and the gateway (`cilium_host`)
- [ ] The **Kubernetes network model**: the 4 rules every CNI must follow
- [ ] What happens, step by step, when the kubelet calls the **CNI plugin**

---

## The story: every cook gets a phone line 📞

When a new cooking station (Pod) opens in a pizza shop (node), the shop manager (kubelet) calls the phone company (the **CNI plugin**, Cilium) and says: *"new station, please connect it."* The phone company:

1. Builds a private booth for the station (a **network namespace**).
2. Runs a phone cable from the booth to the shop's switchboard (a **veth pair**: `eth0` inside, `lxc…` outside).
3. Gives the station a phone number from the shop's number block (an **IP** from the node's **Pod CIDR**).
4. Tells the station *"for any call, dial the switchboard first"* (a **default route** to `cilium_host`).
5. Programs the switchboard so it knows how to reach this new number (**eBPF maps**).

All cooks at one station share **one phone line** (containers in a Pod share one network namespace).

---

## The Kubernetes network model (the 4 golden rules)

Kubernetes doesn't implement networking itself. It sets **rules**, and every CNI (Cilium, Calico, Flannel, AWS VPC CNI…) must obey them:

1. **Every Pod gets its own unique IP address** in the cluster.
2. **Every Pod can reach every other Pod** by that IP, on any node, **without NAT** (the receiver sees the sender's real Pod IP).
3. **Agents on a node** (kubelet, system daemons) can reach all Pods on that node.
4. **Containers inside one Pod** share that IP and reach each other via `localhost`.

Keep these in mind; we'll prove each one.

---

## Step 1 — Create three Pods

Make sure your cluster from Module 00 is running (`kubectl get nodes` → all `Ready`).

```bash
kubectl apply -f 02-pod-networking/manifests/pods.yaml
kubectl wait --for=condition=Ready pod/pod-a pod/pod-b pod/pod-c --timeout=120s
kubectl get pods -o wide
```

```text
NAME    READY   STATUS    IP             NODE
pod-a   1/1     Running   10.244.2.110   k8s-net-hero-worker
pod-b   1/1     Running   10.244.2.58    k8s-net-hero-worker
pod-c   1/1     Running   10.244.1.96    k8s-net-hero-worker2
```

> Your IP numbers will be different. That's fine. **Write down your own** `pod-a`, `pod-b`, `pod-c` IPs; we use them all the time:
>
> ```bash
> POD_A=$(kubectl get pod pod-a -o jsonpath='{.status.podIP}')
> POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
> POD_C=$(kubectl get pod pod-c -o jsonpath='{.status.podIP}')
> echo "pod-a=$POD_A  pod-b=$POD_B  pod-c=$POD_C"
> ```

### Where did those IPs come from?

Each node owns one slice (`/24`) of the Pod network. Pods on that node get addresses from that slice:

```bash
kubectl get nodes -o custom-columns=NODE:.metadata.name,POD_CIDR:.spec.podCIDR
```

```text
NODE                         POD_CIDR
k8s-net-hero-control-plane   10.244.0.0/24
k8s-net-hero-worker          10.244.2.0/24
k8s-net-hero-worker2         10.244.1.0/24
```

`pod-a` and `pod-b` live on `worker` → both start with `10.244.2.`. `pod-c` lives on `worker2` → `10.244.1.`. Handing out addresses from these slices is called **IPAM** (IP Address Management), and Cilium does it.

> 🍕 Each shop has its own block of phone numbers. If you see a number starting with `10.244.1.`, you already know which shop it rings.

---

## Step 2 — Look inside a Pod

```bash
kubectl exec pod-a -- ip -br addr
```

```text
lo        UNKNOWN   127.0.0.1/8
eth0@if75 UP        10.244.2.110/32
```

Two interfaces, exactly like your hand-built namespace:

- **`lo`** — loopback (`127.0.0.1`), for talking to yourself.
- **`eth0@if75`** — the Pod's end of a veth cable. **`@if75`** = "the other end of my cable is interface number 75 **on the node**". We'll find it in Step 4.

### 🤔 Why `/32`?

In Module 01 we used `/24` ("my whole street is directly reachable"). Cilium gives each Pod a **`/32`**: "the only address on my street is **me**". So **every** packet to any other IP — even a Pod on the same node — must go through the gateway. That puts Cilium's eBPF in the middle of every single packet, which is what lets it apply security and visibility to everything.

### The routing table

```bash
kubectl exec pod-a -- ip route
```

```text
default via 10.244.2.181 dev eth0 mtu 1450
10.244.2.181 dev eth0 scope link
```

- Line 2: "the gateway `10.244.2.181` is directly on my cable".
- Line 1: "**everything else** → send to `10.244.2.181`". That's `cilium_host` on the node (Step 4).
- `mtu 1450`: packets are kept 50 bytes smaller than normal (1500) so there's room for the VXLAN envelope when they travel to another node (Module 03).

Ask the kernel how it would reach `pod-c`:

```bash
kubectl exec pod-a -- ip route get $POD_C
```

```text
10.244.1.96 via 10.244.2.181 dev eth0 src 10.244.2.110
```

### The ARP table

```bash
kubectl exec pod-a -- ping -c1 $POD_B
kubectl exec pod-a -- ip neigh
```

```text
10.244.2.181 dev eth0 lladdr a2:b5:3c:9b:0e:c8 REACHABLE
```

Only **one** neighbor: the gateway. The Pod never ARPs for other Pods (it doesn't need to: `/32`!). Remember this MAC address `a2:b5:...`. You'll see it again in Step 4.

---

## Step 3 — Many containers, one network (the `pause` container)

```bash
kubectl apply -f 02-pod-networking/manifests/two-containers.yaml
kubectl wait --for=condition=Ready pod/roommates --timeout=120s
```

The `roommates` Pod has two containers: `nginx` (a web server) and `sidecar` (our toolbox). From the **sidecar**, call **localhost**:

```bash
kubectl exec roommates -c sidecar -- curl -s localhost:80 | grep title
kubectl exec roommates -c sidecar -- ss -ltn
```

```text
<title>Welcome to nginx!</title>
State  Recv-Q Send-Q Local Address:Port  Peer Address:Port
LISTEN 0      511          0.0.0.0:80         0.0.0.0:*
```

The sidecar sees nginx's port 80 **as if it were its own**, because it is: both containers live in the **same network namespace**.

### Prove it from the node

Every Pod also has a hidden container called **`pause`**. Its only job: be born first, **hold the network namespace open**, and sleep forever. App containers then **join** that namespace. If your app container crashes and restarts, the namespace (and the Pod IP) survives because `pause` is still holding it.

Let's look at the namespace ID of each container in `roommates` (run on the node):

```bash
docker exec k8s-net-hero-worker sh -c '
for c in $(crictl ps --pod $(crictl pods --name roommates -q) -q); do
  pid=$(crictl inspect --output go-template --template "{{.info.pid}}" $c)
  name=$(crictl inspect --output go-template --template "{{.status.metadata.name}}" $c)
  echo "$name  pid=$pid  $(readlink /proc/$pid/ns/net)"
done'
```

```text
sidecar  pid=20668  net:[4026533003]
nginx    pid=20556  net:[4026533003]
```

**Same `net:[...]` number = same network namespace.** Two containers, one apartment.

You can even **enter** a Pod's namespace from the node with `nsenter` (this is how debugging tools work under the hood):

```bash
docker exec k8s-net-hero-worker sh -c '
P=$(crictl inspect --output go-template --template "{{.info.pid}}" $(crictl ps --name netshoot --pod $(crictl pods --name pod-a -q) -q))
nsenter -t $P -n ip -br addr'
```

### 💥 Break it on purpose: two containers, one port

```bash
kubectl apply -f 02-pod-networking/manifests/port-clash.yaml
sleep 15
kubectl get pod port-clash
kubectl logs port-clash -c nginx-2 --tail=2
```

```text
NAME         READY   STATUS             RESTARTS
port-clash   1/2     CrashLoopBackOff   3
nginx: [emerg] bind() to 0.0.0.0:80 failed (98: Address in use)
```

Two roommates cannot both own the same bathroom. In real life this happens when two sidecars both default to port 8080 or 9090. Clean up:

```bash
kubectl delete pod port-clash
```

---

## Step 4 — Follow the cable to the node

The Pod said its cable's other end is interface **75** (`eth0@if75`). Let's find number 75 on the node. Two ways to get a shell on a node:

```bash
# Option 1 (kind only): the node is a Docker container
docker exec -it k8s-net-hero-worker bash

# Option 2 (any cluster): a debug Pod in the node's network namespace
kubectl debug node/k8s-net-hero-worker -it --profile=sysadmin --image=nicolaka/netshoot
```

We'll use one-liners with Option 1. First, the cable number, then the node interface with that number:

```bash
IFINDEX=$(kubectl exec pod-a -- cat /sys/class/net/eth0/iflink)
echo "pod-a's cable ends at interface #$IFINDEX on the node"
docker exec k8s-net-hero-worker ip -o link | awk -F': ' -v i=$IFINDEX '$1==i {print $2}'
```

```text
pod-a's cable ends at interface #75 on the node
lxcb33bcef9156f@if74
```

There it is: **`lxcb33bcef9156f`** — the node's end of `pod-a`'s cable (`@if74` points back to the Pod's `eth0`, which is #74 inside the Pod). Now check its MAC:

```bash
docker exec k8s-net-hero-worker ip link show lxcb33bcef9156f | grep ether
```

```text
link/ether a2:b5:3c:9b:0e:c8 ...
```

🤯 **Same MAC as the "gateway" in the Pod's ARP table!** The Pod thinks it is sending packets to gateway `10.244.2.181`, but the frame lands on its own `lxc` device, where **Cilium's eBPF program** grabs it immediately. The gateway is a polite fiction.

### Meet `cilium_host` and friends

```bash
docker exec k8s-net-hero-worker ip -br addr
```

| Interface | What it is |
|---|---|
| `eth0` (`172.18.0.4`) | The node's "real" network card (on the Docker `kind` network) |
| `cilium_host` (`10.244.2.181/32`) | The gateway IP every Pod on this node points to |
| `cilium_net` | The other half of `cilium_host`'s own veth pair (internal plumbing) |
| `cilium_vxlan` | The tunnel device for traffic to other nodes (Module 03) |
| `lxc_health` | A tiny built-in Pod Cilium uses for health checks |
| `lxcXXXXXXXXXXXX` | One per Pod: the node side of each Pod's cable |

How does the node reach its own Pods?

```bash
docker exec k8s-net-hero-worker ip route
```

```text
default via 172.18.0.1 dev eth0
10.244.0.0/24 via 10.244.2.181 dev cilium_host mtu 1450
10.244.1.0/24 via 10.244.2.181 dev cilium_host mtu 1450
10.244.2.0/24 via 10.244.2.181 dev cilium_host
172.18.0.0/16 dev eth0 proto kernel scope link src 172.18.0.4
```

Every Pod network (`10.244.x.0/24`) points to `cilium_host`. From there, **eBPF** decides: local Pod → its `lxc` device; remote Pod → `cilium_vxlan`.

### Cilium's view: endpoints

Cilium calls each Pod an **endpoint**. Ask the agent **on the same node**:

```bash
CILIUM_WORKER=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-net-hero-worker -o name)
kubectl -n kube-system exec $CILIUM_WORKER -c cilium-agent -- cilium-dbg endpoint list
```

```text
ENDPOINT   POLICY (ingress)   POLICY (egress)   IDENTITY   LABELS            IPv4           STATUS
406        Disabled           Disabled          29090      k8s:app=pod-b     10.244.2.58    ready
797        Disabled           Disabled          21135      k8s:app=pod-a     10.244.2.110   ready
```

Notice the **IDENTITY** column: Cilium gives every set of labels a number (`app=pod-a` → `21135`). Security rules and visibility use these identities instead of fragile IP addresses. You'll see this number travel **inside packets** in Module 03.

---

## Step 5 — What happened when the Pod was created (the CNI flow)

Here's the whole sequence, now that you've seen every piece:

1. **Scheduler** picks a node for `pod-a` (`worker`).
2. **Kubelet** on `worker` asks the container runtime (**containerd**) to create a Pod sandbox.
3. containerd starts the **`pause`** container → a fresh **network namespace** is born (only `lo`, DOWN).
4. containerd reads `/etc/cni/net.d/05-cilium.conflist` and runs the CNI binary **`cilium-cni`** with command **`ADD`**.
5. `cilium-cni` asks the local **cilium-agent** for an IP from the node's Pod CIDR (`10.244.2.110`).
6. It creates a **veth pair**: one end becomes **`eth0`** inside the namespace, the other end **`lxc…`** stays on the node.
7. It sets the IP (`/32`) and the **default route** via `cilium_host`.
8. The agent attaches **eBPF programs** to the `lxc…` device and writes the new endpoint into **BPF maps** (IP → endpoint, identity, policy).
9. The **app containers** start and join the `pause` container's network namespace.
10. When the Pod is deleted, the runtime calls `cilium-cni DEL`: cable removed, IP returned to the pool.

See it in the agent's log:

```bash
kubectl delete pod pod-b && kubectl apply -f 02-pod-networking/manifests/pods.yaml
kubectl -n kube-system logs $CILIUM_WORKER -c cilium-agent --since=1m | grep -iE "endpoint|ipam" | head -5
```

---

## Step 6 — Prove golden rule #2: no NAT between Pods

`pod-c` runs nginx, which logs the **source IP** of every visitor:

```bash
kubectl exec pod-a -- curl -s -o /dev/null $POD_C
kubectl logs pod-c --tail=1
```

```text
10.244.2.110 - - [10/Dec/2026:03:46:12 +0000] "GET / HTTP/1.1" 200 615 "-" "curl/8.x"
```

The visitor is `10.244.2.110` = **`pod-a`'s real IP**, even though it came from another node. No address translation. ✅ Rule #2 holds.

---

## Keep these Pods

`pod-a`, `pod-b` and `pod-c` are used in Module 03. Delete only the extra one:

```bash
kubectl delete pod roommates
```

---

## ✅ Recap

- Each node owns a **Pod CIDR** slice; Pods get IPs from it (**IPAM**).
- A Pod has `lo` + `eth0` (a veth end), a **`/32`** IP and **one route**: default via `cilium_host`.
- The node side of the cable is an **`lxc…`** device with an **eBPF program** attached. The "gateway MAC" the Pod sees is the `lxc` device's MAC.
- All containers in a Pod share **one network namespace**, held open by **`pause`** → they share IP and ports and talk over `localhost`.
- The kubelet → containerd → **`cilium-cni ADD`** chain wires everything up for each new Pod.

<details>
<summary><b>🧠 Quiz (click to see answers)</b></summary>

1. **A Pod's IP is `10.244.1.33`. Which node is it on?**
   The node whose `podCIDR` is `10.244.1.0/24` (here: `worker2`).
2. **Why does Cilium give Pods a `/32` instead of a `/24`?**
   So every packet, even to a same-node Pod, goes through the gateway where Cilium's eBPF can route, secure and observe it.
3. **Your app container restarts. Does the Pod IP change?**
   No. The `pause` container still holds the network namespace and IP. (A *new Pod* does get a new IP — Module 04.)
4. **What does `eth0@if75` tell you?**
   It's a veth end whose peer has interface index 75 in another namespace (the node's `lxc…` device).
5. **Two containers in a Pod both listen on 8080. What happens?** The second one fails to bind: `Address in use`.

</details>

---

**Next →** [Module 03: Pod to Pod — Same Node, Across Nodes and the VXLAN Envelope](../03-pod-to-pod/README.md)
