# Module 13 — Calico Deep Dive: BGP, Blocks, Fake Gateways and iptables

> **Goal:** run **Calico**, one of the most widely deployed CNIs, on a second lab cluster, and take it apart: who gets which IP, how Pod addresses are carved into `/26` blocks, the "fake gateway" `169.254.1.1`, how nodes **learn routes from each other with BGP**, what changes when you switch on a **VXLAN tunnel**, and how policy becomes **iptables rules** you can watch counting packets. At the end you'll compare it with Cilium, side by side.

> 📝 **About the outputs:** your IPs, interface names and suffixes will differ. The outputs show the **shape** to look for. Written for Calico **v3.33.1**. If something looks different on your machine, that's a great thing to investigate, and to report in an issue.

> **Take it after:** Modules 00–05 (you need Pods, veth cables, VXLAN and Services in your head). It uses its **own** cluster, so your Cilium cluster is untouched.

![Calico: fake gateway, BGP routes, Felix](../docs/images/calico-bgp.svg)

> 📥 **Landed here directly?** Get the course code first; every command below runs from the repository root:
>
> ```bash
> git clone https://github.com/vellankikoti/k8s-networking-zero-to-hero.git
> cd k8s-networking-zero-to-hero
> ```
>
> This module builds its **own** Calico cluster in Part 0. You only need the tools from [Module 00, Step 1](../00-setup/README.md#step-1--get-the-course-code-and-install-the-tools-one-at-a-time).

---

> 🎬 **See it move first:** [Calico: plain routing with BGP](https://network.learnk8s.in/animations/#calico-bgp). Step through the packet's journey and watch its headers change, then come back and prove it here. (Offline: open `docs/animations/index.html` from your clone.)

## What you will learn

- [ ] Install Calico with the **Tigera operator** and read its health (`tigerastatus`)
- [ ] Explain **every IP** in the cluster: node IPs, `hostNetwork` Pods, Pod IPs
- [ ] How **Calico IPAM** splits the Pod network into `/26` **blocks**, and why it ignores `node.spec.podCIDR`
- [ ] The **`169.254.1.1` fake gateway**, `ee:ee:ee:ee:ee:ee` and **proxy ARP**
- [ ] How nodes exchange Pod routes with **BGP** (`proto bird`, `birdcl`)
- [ ] **No tunnel vs VXLAN**: capture both on the wire
- [ ] How **kube-proxy** builds Services out of iptables (the thing Cilium deleted)
- [ ] How **Felix** turns NetworkPolicy into iptables chains, and Calico-only **GlobalNetworkPolicy**
- [ ] **Calico vs Cilium**: when you'd pick which

---

## The story: the postal service that gossips 📮

Cilium (Modules 00–12) is like a smart self-driving road system: eBPF programs decide where every packet goes.

**Calico** works like an old-school **postal service**:

- Each post office (node) owns a few **postcode ranges** (`/26` blocks of Pod IPs).
- Post offices **gossip** with each other: *"postcodes `192.168.33.0/26` are mine, send those letters to me at `172.18.0.6`"*. That gossip protocol is **BGP**, the same protocol that glues the internet together.
- Every post office writes what it heard into its normal **Linux routing table**. Packets are then delivered by plain Linux routing. No magic, no tunnel (unless you ask for one).
- At each office door, a security guard (**Felix**) checks letters against a list of rules (**iptables**).

The big idea to remember: **Calico mostly configures standard Linux features** (routes, iptables, ARP). That's why everything you learned in Module 01 lets you read a Calico node like a book.

---

## 🎙️ Watch it live

> 🧭 **See it as an animation:** [Network Explorer, Lesson 11: Calico](https://network.learnk8s.in/explorer/?lesson=calico) follows this module's blocks, fake gateway, BGP routes and Felix rules, with real captures and a Whisker screenshot.

Keep the **live network console** open next to your terminal while you do this module: run `./scripts/visual-lab.sh up` from the course folder and open <http://localhost:8080> ([what it is](../big-picture/README.md#stop-0-build-the-lab-5-minutes)). Every connection your commands cause shows up there as one plain-English line. Press **— mark —** before a command to see exactly what *that* command did.

This module builds a **different** cluster with Calico instead of Cilium, so the console (which reads Cilium's Hubble) has nothing to show here. Calico has its own live view: **Whisker**, which you'll open in this module. It shows the same kind of story: every flow, and which policy allowed or denied it.

---

## Part 0 — Build the Calico lab cluster

> 💻 **Resources:** two kind clusters at once means 6 node containers. If your laptop has 8 GB RAM, delete the Cilium cluster first (`kind delete cluster --name k8s-networking`) and recreate it later with `./scripts/setup-cluster.sh`.

Look at [`kind-calico.yaml`](./kind-calico.yaml). Three differences from Module 00, on purpose:

| Setting | Cilium cluster | Calico cluster | Why |
|---|---|---|---|
| `podSubnet` | `10.244.0.0/16` | `192.168.0.0/16` | So you always know which cluster you are looking at |
| kube-proxy | **none** (Cilium eBPF) | **iptables** (kept) | To see the classic Service implementation |
| Port mappings | 31100, 31211, 31443 | none | So both clusters can run at the same time |

```bash
kind create cluster --config 13-calico-deep-dive/kind-calico.yaml
kubectl config current-context      # → kind-calico-lab  (kind switched for you)
kubectl get nodes -o wide
```

```text
NAME                       STATUS     ROLES           VERSION   INTERNAL-IP
calico-lab-control-plane   NotReady   control-plane   v1.37.0   172.18.0.6
calico-lab-worker          NotReady   <none>          v1.37.0   172.18.0.5
calico-lab-worker2         NotReady   <none>          v1.37.0   172.18.0.7
```

`NotReady` again: no CNI yet. You know why (Module 00). But one thing is new:

```bash
kubectl get pods -n kube-system -o wide | grep -E "NAME|kube-proxy|coredns"
```

```text
NAME                    READY   STATUS    IP           NODE
coredns-...             0/1     Pending   <none>       <none>
coredns-...             0/1     Pending   <none>       <none>
kube-proxy-4mz8x        1/1     Running   172.18.0.5   calico-lab-worker
kube-proxy-9qtrv        1/1     Running   172.18.0.6   calico-lab-control-plane
kube-proxy-x7l2c        1/1     Running   172.18.0.7   calico-lab-worker2
```

🤔 **kube-proxy is `Running` with no CNI, but CoreDNS is `Pending`.** Same lesson as Module 02 Step 7: kube-proxy is `hostNetwork: true` and uses the node's IP, so it doesn't need a CNI. CoreDNS is a normal Pod and must wait for one.

> 🧠 **Remember these switches:** `kubectl config use-context kind-calico-lab` for this module, `kubectl config use-context kind-k8s-networking` to go back to the Cilium cluster.

---

## Part 1 — Install Calico (the operator way)

Production installs use the **Tigera operator**: you install an operator, then describe what you want in an `Installation` object, and the operator builds it.

```bash
CALICO_VERSION=v3.33.1
kubectl create -f https://raw.githubusercontent.com/projectcalico/calico/${CALICO_VERSION}/manifests/operator-crds.yaml
kubectl create -f https://raw.githubusercontent.com/projectcalico/calico/${CALICO_VERSION}/manifests/tigera-operator.yaml
kubectl -n tigera-operator rollout status deploy/tigera-operator
```

> 💡 `create`, not `apply`: the CRD file is ~3.5 MB, too big for the `last-applied` annotation that `apply` writes.

Now read [`manifests/installation.yaml`](./manifests/installation.yaml): every line is commented. The key choices:

| Field | Our value | Meaning |
|---|---|---|
| `bgp` | `Enabled` | Nodes exchange Pod routes with BGP |
| `linuxDataplane` | `Iptables` | Felix enforces policy with iptables (Calico also has `Nftables`, `BPF` and `VPP` dataplanes) |
| `ipPools[0].cidr` | `192.168.0.0/16` | Must match the cluster's `podSubnet` |
| `blockSize` | `26` | Nodes take Pod IPs in chunks of 64 |
| `encapsulation` | `None` | No tunnel: packets travel with real Pod IPs |
| `natOutgoing` | `Enabled` | Traffic leaving the Pod network is SNATed to the node IP |

```bash
kubectl create -f 13-calico-deep-dive/manifests/installation.yaml
# the operator now builds Calico (2–4 min). Wait for the parts that carry traffic:
# calico-node (one per node: routes + policy) and the controller. No Ctrl-C needed.
until kubectl -n calico-system get ds/calico-node deploy/calico-kube-controllers >/dev/null 2>&1; do sleep 5; done
kubectl -n calico-system rollout status ds/calico-node --timeout=10m
kubectl -n calico-system rollout status deploy/calico-kube-controllers --timeout=5m
kubectl get tigerastatus
```

> The extras (`apiserver`, `goldmane`, `whisker`) can take another minute to say `AVAILABLE True`. You don't need them until the Whisker step near the end; run `kubectl get tigerastatus` again any time to check.

```text
NAME        AVAILABLE   PROGRESSING   DEGRADED   SINCE
apiserver   True        False         False      30s
calico      True        False         False      55s
goldmane    True        False         False      40s
ippools     True        False         False      80s
whisker     True        False         False      40s
```

```bash
kubectl get nodes
```

All three `Ready`. 🎉 Same journey as Cilium: no CNI → `NotReady` → CNI → `Ready`.

---

## Part 2 — Who gets which IP? (the mystery, solved for good)

```bash
kubectl get pods -A -o custom-columns=NS:.metadata.namespace,POD:.metadata.name,IP:.status.podIP,NODE:.spec.nodeName,HOSTNET:.spec.hostNetwork \
  | grep -E "NS|calico|tigera|coredns|kube-proxy|etcd|apiserver|csi"
```

Expected shape:

```text
NS                 POD                                        IP                NODE                       HOSTNET
calico-apiserver   calico-apiserver-6f8d9c7b4-2xkqp           192.168.33.65     calico-lab-worker2         <none>
calico-system      calico-kube-controllers-7c9b8d6f5-lm4wn    192.168.33.66     calico-lab-worker2         <none>
calico-system      calico-node-8wq2n                          172.18.0.5        calico-lab-worker          true
calico-system      calico-node-k4tmd                          172.18.0.6        calico-lab-control-plane   true
calico-system      calico-node-zp9x7                          172.18.0.7        calico-lab-worker2         true
calico-system      calico-typha-5d7f8b9c6-qv2rt               172.18.0.7        calico-lab-worker2         true
calico-system      csi-node-driver-6rjxt                      192.168.120.1     calico-lab-worker          <none>
kube-system        coredns-...                                192.168.120.2     calico-lab-worker          <none>
kube-system        etcd-calico-lab-control-plane              172.18.0.6        calico-lab-control-plane   true
kube-system        kube-apiserver-calico-lab-control-plane    172.18.0.6        calico-lab-control-plane   true
kube-system        kube-proxy-4mz8x                           172.18.0.5        calico-lab-worker          true
tigera-operator    tigera-operator-6b7d9c8f4-hx2lp            172.18.0.6        calico-lab-control-plane   true
```

Here's the full answer to *"why do Calico Pods have the node's IP?"*:

| Pod | Network | Why |
|---|---|---|
| `calico-node` | **host** (each node's IP) | It **builds** the Pod network on that node: creates `cali…` cables, writes routes, runs BGP, programs iptables. It can't sit inside the network it is building. |
| `calico-typha` | **host** | A fan-out cache between the API server and every `calico-node`. It must be reachable before Pod networking works. |
| `tigera-operator` | **host** | It installs Calico, so it runs before there is any Pod network. |
| `etcd`, `kube-apiserver`, ... | **host** (control-plane IP) | Static Pods, needed before anything else. |
| `kube-proxy` | **host** | Programs the node's iptables for Services. |
| `calico-kube-controllers`, `calico-apiserver`, `coredns`, `csi-node-driver`, `goldmane`, `whisker` | **Pod IP** (`192.168.x.x`) | Ordinary Pods. They get a cable and an IP from Calico, like your apps. |

> 🍕 The post office staff live **in** the post office building (the node). Customers (Pods) get their own mailboxes (Pod IPs).

**Rule of thumb you can use on any cluster:** if a Pod's IP equals its node's IP, it has `hostNetwork: true`. Check with `kubectl get pod X -o jsonpath='{.spec.hostNetwork}'`.

---

## Part 3 — IPAM: blocks, not slices

Create the lab Pods:

```bash
kubectl apply -f 13-calico-deep-dive/manifests/pods.yaml
kubectl wait --for=condition=Ready pod/web-a pod/web-b pod/web-c --timeout=180s
kubectl get pods -o wide
```

```text
NAME    READY   STATUS    IP                NODE
web-a   1/1     Running   192.168.120.4     calico-lab-worker
web-b   1/1     Running   192.168.120.5     calico-lab-worker
web-c   1/1     Running   192.168.33.70     calico-lab-worker2
```

Now compare with what **Kubernetes** thinks each node's Pod range is:

```bash
kubectl get nodes -o custom-columns=NODE:.metadata.name,K8S_POD_CIDR:.spec.podCIDR
```

```text
NODE                       K8S_POD_CIDR
calico-lab-control-plane   192.168.0.0/24
calico-lab-worker          192.168.2.0/24
calico-lab-worker2         192.168.1.0/24
```

🤯 `web-a` is `192.168.120.4` but its node's `podCIDR` is `192.168.2.0/24`. **Calico ignores `podCIDR`**. It runs its own IPAM:

```bash
kubectl get blockaffinities.crd.projectcalico.org -o custom-columns=NODE:.spec.node,BLOCK:.spec.cidr,STATE:.spec.state
```

```text
NODE                       BLOCK               STATE
calico-lab-control-plane   192.168.8.192/26    confirmed
calico-lab-worker          192.168.120.0/26    confirmed
calico-lab-worker2         192.168.33.64/26    confirmed
```

| | Cilium (Module 02) | Calico |
|---|---|---|
| Unit | one `/24` per node (256 IPs) | `/26` **blocks** (64 IPs), as many as needed |
| Source of truth | `node.spec.podCIDR` (ipam `kubernetes`) | Calico's own `IPAMBlock` objects |
| Node runs out | stuck at 256 Pods' worth | grabs **another block** |

### 💥 Overflow a block

A `/26` holds 64 addresses. Put 70 Pods on `worker2`:

```bash
kubectl apply -f 13-calico-deep-dive/manifests/many-pods.yaml
kubectl rollout status deploy/crowd --timeout=300s
kubectl get blockaffinities.crd.projectcalico.org -o custom-columns=NODE:.spec.node,BLOCK:.spec.cidr | grep worker2
```

```text
calico-lab-worker2   192.168.33.64/26
calico-lab-worker2   192.168.33.128/26
```

`worker2` grabbed a **second block**. Each block becomes **one route** on the other nodes (Part 5), so blocks keep routing tables small: 1,000 Pods ≈ 16 routes, not 1,000.

```bash
kubectl delete -f 13-calico-deep-dive/manifests/many-pods.yaml
```

> ⚠️ **Production gotcha:** in big clusters with a `/26` block size and lots of nodes, the Pod CIDR can run out of *blocks* long before it runs out of *addresses*. Plan `cidr` and `blockSize` together.

---

## Part 4 — Inside a Calico Pod: the fake gateway

```bash
kubectl exec web-a -- ip -br addr show eth0
kubectl exec web-a -- ip route
WEB_B=$(kubectl get pod web-b -o jsonpath='{.status.podIP}')
kubectl exec web-a -- ping -c1 -W1 $WEB_B >/dev/null; kubectl exec web-a -- ip neigh   # talk to someone, then look at the ARP table
```

```text
eth0@if12   UP   192.168.120.4/32
default via 169.254.1.1 dev eth0
169.254.1.1 dev eth0 scope link
169.254.1.1 dev eth0 lladdr ee:ee:ee:ee:ee:ee REACHABLE
```

Three surprises:

1. **`/32`** again, like Cilium: every packet must go through the gateway.
2. **The gateway is `169.254.1.1`**, a link-local address that **exists nowhere**. No interface on the node has it.
3. **Its MAC is `ee:ee:ee:ee:ee:ee`**.

So who answers the ARP for an IP that doesn't exist? Look at the node end of the cable:

```bash
docker exec calico-lab-worker ip -br link | grep cali
CALI=$(docker exec calico-lab-worker ip -br link | grep -m1 cali | cut -d@ -f1)
docker exec calico-lab-worker cat /proc/sys/net/ipv4/conf/$CALI/proxy_arp
```

```text
cali1b2c3d4e5f6@if2   UP   ee:ee:ee:ee:ee:ee <BROADCAST,MULTICAST,UP,LOWER_UP>
1
```

Every `cali…` device has MAC `ee:ee:ee:ee:ee:ee` and **`proxy_arp = 1`**: *"whatever IP you ask for, I'll answer with my own MAC"*. The Pod ARPs for `169.254.1.1`, the `cali` device answers, and the packet lands in the node's routing table. Then normal Linux routing takes over.

| | Cilium | Calico |
|---|---|---|
| Pod's gateway | a real IP on `cilium_host` | fake `169.254.1.1` |
| Who answers ARP | eBPF / the `lxc` device | **proxy ARP** on `cali…` |
| Node-side cable | `lxc…` (eBPF attached) | `cali…` (plain veth + routes + iptables) |

> 🍕 The Pod posts every letter into one slot labelled "post office". There is no clerk called "169.254.1.1"; the slot itself is the post office.

---

## Part 5 — BGP: how nodes learn each other's Pods

The routing table of `worker`:

```bash
docker exec calico-lab-worker ip route
```

```text
default via 172.18.0.1 dev eth0
172.18.0.0/16 dev eth0 proto kernel scope link src 172.18.0.5
192.168.8.192/26 via 172.18.0.6 dev eth0 proto bird
192.168.33.64/26 via 172.18.0.7 dev eth0 proto bird
blackhole 192.168.120.0/26 proto bird
192.168.120.4 dev cali1b2c3d4e5f6 scope link
192.168.120.5 dev cali9f8e7d6c5b4 scope link
```

Read it line by line:

| Route | Meaning |
|---|---|
| `192.168.33.64/26 via 172.18.0.7 ... proto bird` | "Pods in worker2's block: hand to `172.18.0.7`". **`proto bird`** = learned via BGP from **BIRD**, the routing daemon inside `calico-node`. |
| `192.168.120.4 dev cali…` | A local Pod: push it down its cable. One `/32` route per local Pod. |
| `blackhole 192.168.120.0/26` | My own block. An address from my block with no Pod behind it gets **dropped** here, instead of bouncing around the network. |

### Talk to BIRD directly

```bash
NODEPOD=$(kubectl get pod -n calico-system -l k8s-app=calico-node \
  --field-selector spec.nodeName=calico-lab-worker -o name)
kubectl exec -n calico-system $NODEPOD -c calico-node -- birdcl -s /var/run/calico/bird.ctl show protocols
kubectl exec -n calico-system $NODEPOD -c calico-node -- birdcl -s /var/run/calico/bird.ctl show route
```

```text
name     proto    table    state  since       info
Mesh_172_18_0_6 BGP      master   up     10:41:12    Established
Mesh_172_18_0_7 BGP      master   up     10:41:13    Established
...
192.168.33.64/26   via 172.18.0.7 on eth0 [Mesh_172_18_0_7 10:41:14] * (100/0) [i]
192.168.8.192/26   via 172.18.0.6 on eth0 [Mesh_172_18_0_6 10:41:13] * (100/0) [i]
```

`Mesh_…` = a **full mesh**: every node peers with every other node. That's fine for ~100 nodes. Bigger clusters use **route reflectors**, or peer with the datacenter's top-of-rack switches so that the **physical network** knows Pod IPs (then Pods are reachable from outside the cluster without any NAT).

### See the raw packets: no tunnel

Run a capture on `worker`'s `eth0` while `web-a` talks to `web-c` on the other node:

```bash
docker exec calico-lab-worker sh -c 'command -v tcpdump || (apt-get update -qq && apt-get install -y -qq tcpdump)' >/dev/null
WEB_C=$(kubectl get pod web-c -o jsonpath='{.status.podIP}')
docker exec calico-lab-worker timeout 5 tcpdump -ni eth0 -c 4 "icmp" &
sleep 1; kubectl exec web-a -- ping -c2 $WEB_C; wait
```

```text
IP 192.168.120.4 > 192.168.33.70: ICMP echo request, id 7, seq 1, length 64
IP 192.168.33.70 > 192.168.120.4: ICMP echo reply, id 7, seq 1, length 64
```

**Pod IP to Pod IP, straight on the wire.** Compare with Module 03 on Cilium, where the same capture showed a VXLAN envelope (`UDP 8472`, outer node IPs).

### 💥 Kill BGP and watch routes vanish

```bash
WEB_C=$(kubectl get pod web-c -o jsonpath='{.status.podIP}')
docker pause calico-lab-worker2                 # freeze the whole node: its BGP speaker goes silent
# BGP only declares a silent peer dead when its "hold timer" expires (a few minutes). Watch:
until ! docker exec calico-lab-worker ip route | grep -q "via $(docker inspect -f '{{.NetworkSettings.Networks.kind.IPAddress}}' calico-lab-worker2)"; do
  date +%T; docker exec calico-lab-worker ip route | grep proto | grep -v blackhole; sleep 15
done
echo "💥 routes to worker2's blocks are GONE"
kubectl exec web-a -- ping -c2 -W1 $WEB_C || echo "✋ no route, so the ping fails: exactly what we expected"
docker unpause calico-lab-worker2
sleep 30; docker exec calico-lab-worker ip route | grep proto   # back
```

> 🧠 That's the deal with routed networking: the routes **are** the network. In production, "Pods on node X unreachable from everywhere" very often means "BGP session to node X is down". First command: `birdcl show protocols` (or `calicoctl node status`).

> ⚠️ **Why doesn't everyone run `encapsulation: None`?** It only works when the network between nodes will carry packets with Pod IPs. kind's Docker bridge does. AWS/GCP/Azure networks **drop** packets whose IPs they don't know, unless you configure them (route tables, disabled source/dest check). That's why `IPIPCrossSubnet` / `VXLANCrossSubnet` exist: **no tunnel inside a subnet, tunnel only across subnets.**

---

## Part 6 — Add a VXLAN pool and compare on the wire

Instead of changing the existing pool, add a **second pool** that uses VXLAN, and a namespace whose Pods use it:

```bash
kubectl apply -f 13-calico-deep-dive/manifests/vxlan-pool.yaml
kubectl -n tunnel wait --for=condition=Ready pod/tun-a pod/tun-c --timeout=180s
kubectl get ippools
kubectl -n tunnel get pods -o wide
```

```text
NAME                  CREATED AT
default-ipv4-ippool   ...
vxlan-pool            ...

NAME    READY   STATUS    IP            NODE
tun-a   1/1     Running   10.10.12.1    calico-lab-worker
tun-c   1/1     Running   10.10.200.65  calico-lab-worker2
```

A new device and new routes appeared on the node:

```bash
docker exec calico-lab-worker ip -d link show vxlan.calico | head -3
docker exec calico-lab-worker ip route | grep 10.10.
```

```text
vxlan.calico: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1450 ...
    vxlan id 4096 local 172.18.0.5 dev eth0 srcport 0 0 dstport 4789 ...
10.10.200.64/26 via 10.10.200.64 dev vxlan.calico onlink
blackhole 10.10.12.0/26 proto 80
10.10.12.1 dev cali7a8b9c0d1e2 scope link
```

Now capture both kinds of traffic at once:

```bash
WEB_C=$(kubectl get pod web-c -o jsonpath='{.status.podIP}')
TUN_C=$(kubectl -n tunnel get pod tun-c -o jsonpath='{.status.podIP}')
docker exec calico-lab-worker timeout 8 tcpdump -ni eth0 -c 6 "icmp or udp port 4789" &
sleep 1
kubectl exec web-a -- ping -c1 $WEB_C                   # default pool: routed
kubectl -n tunnel exec tun-a -- ping -c1 $TUN_C         # vxlan pool: tunnelled
wait
```

```text
IP 192.168.120.4 > 192.168.33.70: ICMP echo request ...
IP 192.168.33.70 > 192.168.120.4: ICMP echo reply ...
IP 172.18.0.5.39012 > 172.18.0.7.4789: VXLAN, flags [I] (0x08), vni 4096
IP 10.10.12.1 > 10.10.200.65: ICMP echo request ...
IP 172.18.0.7.51830 > 172.18.0.5.4789: VXLAN, flags [I] (0x08), vni 4096
IP 10.10.200.65 > 10.10.12.1: ICMP echo reply ...
```

Same nodes, same wire, two behaviours: **routed** (Pod IPs on the wire) vs **VXLAN** (node IPs outside, Pod IPs inside, on UDP **4789**, the standard port, where Cilium uses 8472).

> 💡 **Why `mtu 1450` on `vxlan.calico`?** VXLAN adds 50 bytes of headers. Same lesson as Module 03.

---

## Part 7 — kube-proxy: the Service machinery Cilium removed

This cluster still has kube-proxy in iptables mode. Let's find the `web` Service in the node's iptables:

```bash
kubectl get svc web
SVC_IP=$(kubectl get svc web -o jsonpath='{.spec.clusterIP}')
docker exec calico-lab-worker iptables-save -t nat | grep "$SVC_IP"
```

```text
-A KUBE-SERVICES -d 10.96.142.7/32 -p tcp -m comment --comment "default/web cluster IP" -m tcp --dport 80 -j KUBE-SVC-LOLE4ISW44XBNF3G
```

Follow the chain:

```bash
SVC_IP=$(kubectl get svc web -o jsonpath='{.spec.clusterIP}')
CHAIN=$(docker exec calico-lab-worker iptables-save -t nat | grep "$SVC_IP" | grep -o "KUBE-SVC-[A-Z0-9]*" | head -1)
docker exec calico-lab-worker iptables-save -t nat | grep "^-A $CHAIN"
```

```text
-A KUBE-SVC-LOLE4ISW44XBNF3G -m statistic --mode random --probability 0.50000000000 -j KUBE-SEP-ABCD...
-A KUBE-SVC-LOLE4ISW44XBNF3G -j KUBE-SEP-WXYZ...
```

```bash
docker exec calico-lab-worker iptables-save -t nat | grep "^-A KUBE-SEP" | grep DNAT
```

```text
-A KUBE-SEP-ABCD... -p tcp -m tcp -j DNAT --to-destination 192.168.120.5:80
-A KUBE-SEP-WXYZ... -p tcp -m tcp -j DNAT --to-destination 192.168.33.70:80
```

That's **all** a ClusterIP Service is in kube-proxy mode: a **coin flip** (`--probability 0.5`) followed by a **DNAT**. With 3 endpoints you'd see `0.333`, then `0.5`, then the last one unconditionally.

### 💥 Feel the scale problem

```bash
docker exec calico-lab-worker sh -c 'iptables-save | wc -l'
kubectl scale deploy/coredns -n kube-system --replicas=10
sleep 15
docker exec calico-lab-worker sh -c 'iptables-save | wc -l'
kubectl scale deploy/coredns -n kube-system --replicas=2
```

Every endpoint adds rules on **every** node, and the kernel walks them **in order**. With 10,000 Services this becomes millions of rules and slow updates. That's the reason for kube-proxy's `nftables`/IPVS modes, and for eBPF replacements like Cilium (Module 05) and Calico's own eBPF dataplane.

> 🧪 **Prove the difference:** on the Cilium cluster, `docker exec k8s-networking-worker sh -c 'iptables-save | grep -c KUBE-SVC'` → `0`.

---

## Part 8 — Felix: NetworkPolicy becomes iptables

Before any policy, `web-a` reaches `web-b`:

```bash
WEB_B=$(kubectl get pod web-b -o jsonpath='{.status.podIP}')
kubectl exec web-a -- curl -s -m 2 -o /dev/null -w "%{http_code}\n" $WEB_B
```

```text
200
```

Every Pod gets two chains on its node: **`cali-tw-<cali dev>`** ("**t**o **w**orkload", ingress) and **`cali-fw-<cali dev>`** ("**f**rom **w**orkload", egress). Find `web-b`'s:

```bash
WEB_B=$(kubectl get pod web-b -o jsonpath='{.status.podIP}')
WEB_B_DEV=$(docker exec calico-lab-worker ip route | grep "^$WEB_B " | awk '{print $3}')
echo $WEB_B_DEV
docker exec calico-lab-worker iptables -L cali-tw-$WEB_B_DEV -n -v
```

Now apply **default deny** for `role=web` Pods and look again:

```bash
WEB_B=$(kubectl get pod web-b -o jsonpath='{.status.podIP}')
WEB_B_DEV=$(docker exec calico-lab-worker ip route | grep "^$WEB_B " | awk '{print $3}')
kubectl apply -f 13-calico-deep-dive/manifests/policy-default-deny.yaml
sleep 2
kubectl exec web-a -- curl -s -m 2 -o /dev/null -w "%{http_code}\n" $WEB_B ; echo "exit=$?"
docker exec calico-lab-worker iptables -L cali-tw-$WEB_B_DEV -n -v
```

The `curl` times out (exit `28`), and the chain now jumps to a policy chain (`cali-pi-…`, **p**olicy **i**nbound) and ends with a **DROP** whose packet counter just went up. Now allow `web-a`:

```bash
WEB_B=$(kubectl get pod web-b -o jsonpath='{.status.podIP}')
kubectl apply -f 13-calico-deep-dive/manifests/policy-allow-web-a.yaml
sleep 2
kubectl exec web-a -- curl -s -m 2 -o /dev/null -w "%{http_code}\n" $WEB_B
docker exec calico-lab-worker sh -c 'iptables-save -t filter | grep "^-A cali-pi-" | head'
```

You'll find a rule matching the **source IPs of Pods labelled `app=web-a`** through an **ipset** (`cali40s:…`). Look inside it:

```bash
NODEPOD=$(kubectl get pod -n calico-system -l k8s-app=calico-node \
  --field-selector spec.nodeName=calico-lab-worker -o name)
kubectl exec -n calico-system $NODEPOD -c calico-node -- ipset list | grep -A8 "^Name: cali40s" | head -20    # calico-node is hostNetwork: same kernel ipsets as the node
```

The set contains `web-a`'s IP. Delete and recreate `web-a`, and the set updates within a second: **labels → IPs → ipsets → iptables**, kept in sync by Felix.

> 🧠 **Cilium vs Calico policy, at the lowest level:** Calico matches **IP addresses** (from an ipset). Cilium matches a **security identity** number carried with the packet (Module 09). Both start from labels; they differ in what they compare per packet.

### Calico-only: GlobalNetworkPolicy, explicit Deny, order

Kubernetes NetworkPolicy only *allows*, and only inside one namespace. Calico adds **cluster-wide** policies with **Deny** and an **order**. Read [`manifests/global-deny-external.yaml`](./manifests/global-deny-external.yaml), then:

```bash
kubectl exec web-a -- curl -s -m 3 -o /dev/null -w "%{http_code}\n" https://example.com   # 200 before
kubectl apply -f 13-calico-deep-dive/manifests/global-deny-external.yaml
kubectl get globalnetworkpolicies
kubectl exec web-a -- curl -s -m 3 -o /dev/null -w "%{http_code}\n" https://example.com ; echo "exit=$?"   # blocked
kubectl -n tunnel exec tun-a -- curl -s -m 3 -o /dev/null -w "%{http_code}\n" https://example.com    # still 200: excluded namespace
```

### See it in Whisker (Calico's flow UI)

Make sure Whisker is up (it's one of the extras the operator installs last):

```bash
until kubectl -n calico-system get deploy/whisker >/dev/null 2>&1; do sleep 5; done
kubectl -n calico-system rollout status deploy/whisker --timeout=5m
```

<!-- test: timeout 15 -->
```bash
kubectl port-forward -n calico-system svc/whisker 8081:8443     # Whisker serves HTTPS on 8443
```

Open <https://localhost:8081> (it uses a self-signed certificate: accept the browser's warning, or click "Advanced → Proceed"). Killercoda / iximiuz Labs: add `--address 0.0.0.0` and open port `8081` in the lab's port menu, [see Module 00](../00-setup/README.md#opening-a-web-ui-from-killercoda-iximiuz-labs-or-a-remote-vm)), re-run the curls, and watch **allowed** and **denied** flows appear with the policy that decided them. That's the same job as Hubble in Module 08.

Clean up the policies:

```bash
kubectl delete --ignore-not-found -f 13-calico-deep-dive/manifests/global-deny-external.yaml \
  -f 13-calico-deep-dive/manifests/policy-allow-web-a.yaml \
  -f 13-calico-deep-dive/manifests/policy-default-deny.yaml
```

---

## Part 9 — Calico vs Cilium: the honest comparison

| | **Calico** (this module, iptables dataplane) | **Cilium** (Modules 00–12) |
|---|---|---|
| Moves packets with | Linux routing (+ optional IPIP/VXLAN) | eBPF programs (+ optional VXLAN/Geneve) |
| Pod routes learned via | **BGP** (BIRD) | Kubernetes API (+ optional BGP) |
| Talks to physical routers | ✅ Native, its strongest feature | ✅ Supported (BGP control plane) |
| Services | kube-proxy (or Calico eBPF dataplane) | eBPF kube-proxy replacement |
| Policy matching | IPs in ipsets | Security identities |
| L7 (HTTP) policy | Via Istio/Envoy integration | Built-in (Envoy) |
| Flow visibility | Whisker / Goldmane | Hubble |
| Debug with standard tools | ✅ `ip route`, `iptables`, `ipset` | Mostly `cilium-dbg` / `bpftool` |
| Windows nodes | ✅ | Limited |

**When teams pick Calico:** they want Pod IPs routed by their datacenter network via BGP, they run Windows nodes, or they want a dataplane they can debug with classic Linux tools.
**When teams pick Cilium:** they want eBPF performance at large scale, identity-based and L7 policy, and Hubble's deep visibility.

Both are production-grade. Having taken both apart, you can now run, compare and debug either one.

---

## Clean up

```bash
kind delete cluster --name calico-lab
kubectl config use-context kind-k8s-networking 2>/dev/null \
  || echo "No Cilium cluster any more: rebuild it with ./scripts/setup-cluster.sh"   # back to the Cilium cluster
```

---

## ✅ Recap

- `calico-node`, `calico-typha`, `tigera-operator` and `kube-proxy` use the **node's IP** because they are `hostNetwork: true`. They build the Pod network, so they can't live in it.
- Calico IPAM hands out **`/26` blocks** and ignores `node.spec.podCIDR`. A full node just takes another block.
- A Calico Pod's gateway **`169.254.1.1` doesn't exist**: the `cali…` device answers ARP with **proxy ARP** and MAC `ee:ee:ee:ee:ee:ee`.
- Nodes learn each other's blocks via **BGP** (`proto bird`). Lose the BGP session, lose the routes.
- **Encapsulation** is a per-pool choice: `None` (routed), `IPIP`, `VXLAN` (UDP 4789), or `CrossSubnet` variants.
- kube-proxy implements a Service as a **random-probability jump + DNAT** in iptables.
- **Felix** turns policy into `cali-tw-` / `cali-fw-` / `cali-pi-` chains and **ipsets** of Pod IPs.

<details>
<summary><b>🧠 Quiz (click to see answers)</b></summary>

1. **On a Calico cluster `calico-node-x7` has IP `10.0.1.15`, the same as node `node-3`. Is something broken?**
   No. `calico-node` runs with `hostNetwork: true`, so it shows the node's IP.
2. **A Pod has IP `192.168.33.70`, but its node's `podCIDR` is `192.168.1.0/24`. Bug?**
   No. Calico IPAM uses its own `/26` blocks and ignores `podCIDR`.
3. **No interface anywhere has `169.254.1.1`. How do Calico Pods reach their gateway?**
   The node-side `cali…` veth has `proxy_arp=1` and answers ARP for any address with its own MAC.
4. **You see `blackhole 192.168.120.0/26 proto bird` on a node. Should you delete it?**
   No. It's the node's own block: unused addresses in it are dropped locally instead of looping.
5. **Pods on one node became unreachable from all other nodes; that node's own Pods talk fine. First command?**
   `birdcl show protocols` (or `calicoctl node status`): a BGP session that's down means the other nodes lost the route to that node's blocks.
6. **Your cluster runs in AWS with `encapsulation: None` across two subnets and cross-subnet Pod traffic is dropped. Why, and what's the fix?**
   The cloud network doesn't know Pod IPs (and checks source/destination). Use `VXLANCrossSubnet` or `IPIPCrossSubnet`.
7. **A Service has 4 endpoints. What `--probability` values will kube-proxy write?**
   `0.25`, `0.333…`, `0.5`, then the last rule unconditionally.

</details>

---

**Next →** [Module 14: Cilium Deep Dive — Read Its Brain](../14-cilium-deep-dive/README.md)
