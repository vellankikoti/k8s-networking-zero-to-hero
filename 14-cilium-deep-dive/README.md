# Module 14 — Cilium Deep Dive: Read Its Brain, Change Its Mind

> **Goal:** stop treating Cilium as a black box. You'll open the agent, read its configuration, follow a Pod's **security identity** from labels to an eBPF map entry, kill the agent **while traffic flows** (and see nothing break), switch the whole cluster from **VXLAN tunnel to native routing** live, turn on **WireGuard encryption** and prove it on the wire, and catch the socket load balancer making Service IPs disappear.

> **Take it after:** Modules 00–09 (you need Pods, VXLAN, Services, eBPF basics and policy). It uses the Cilium cluster from Module 00 and `pod-a`, `pod-b`, `pod-c` from Module 02.

> 📝 **About the outputs:** IPs, identity numbers and Pod suffixes differ on your machine. The outputs show the **shape** to look for, for Cilium **1.20**.

> 📥 **Landed here directly?** Get the course code first; every command below runs from the repository root:
>
> ```bash
> git clone https://github.com/vellankikoti/k8s-networking-zero-to-hero.git
> cd k8s-networking-zero-to-hero
> ```
>
> No cluster yet? Build it in [Module 00](../00-setup/README.md): install each tool by hand (Step 1), then create the cluster (Steps 2–6). Already know how? `./scripts/setup-cluster.sh` does Steps 3–5 in one go.

---

> 🎬 **See it move first:** [HTTP rules through Envoy](https://network.learnk8s.in/animations/#envoy) · [VXLAN and identities on the wire](https://network.learnk8s.in/animations/#cross-node). Step through the packet's journey and watch its headers change, then come back and prove it here. (Offline: open `docs/animations/index.html` from your clone.)

## What you will learn

- [ ] The **parts** of Cilium (agent, operator, CNI plugin, Envoy, Hubble) and where each runs
- [ ] How to read Cilium's **real configuration** and health like an operator
- [ ] **Identities**: labels → number → eBPF policy map, and what happens when labels change
- [ ] **Conntrack and NAT** tables: the kernel's memory of every connection
- [ ] Why **killing the agent doesn't kill traffic**
- [ ] **Tunnel vs native routing**, switched live, captured on the wire
- [ ] **WireGuard** transparent encryption, proven with `tcpdump`
- [ ] The **socket load balancer**: why a Service IP never shows up on the wire from the node
- [ ] The production **toolbox**: `cilium-dbg`, `cilium sysdump`, `cilium connectivity test`

---

## The story: the head chef and the recipe cards 👨‍🍳

The **Cilium agent** is a head chef. Every few seconds it reads the orders from head office (the Kubernetes API: Pods, Services, policies) and writes **recipe cards** for the line cooks (eBPF programs and maps in the kernel).

The line cooks never talk to head office. They just follow the cards, millions of times per second.

So what happens if the head chef walks out for five minutes? **The cooks keep cooking** from the cards they already have. Only *new* orders wait until the chef comes back. Keep that picture in mind; you'll prove it in Part 5.

---

## 🎙️ Watch it live

> 🧭 **See it as an animation:** [Network Explorer, Lesson 12: Cilium deep dive](https://network.learnk8s.in/explorer/?lesson=cilium-deep) replays this module's identities, the agent kill (150/150 pings), the plaintext secret on the wire and the socket load balancer.

Keep the **live network console** open next to your terminal while you do this module: run `./scripts/visual-lab.sh up` from the course folder and open <http://localhost:8080> ([what it is](../big-picture/README.md#stop-0-build-the-lab-5-minutes)). Every connection your commands cause shows up there as one plain-English line. Press **— mark —** before a command to see exactly what *that* command did.

- Keep the console open through this module's Cilium experiments: when you change how Cilium works (the agent kill, VXLAN to native routing, WireGuard encryption), watch whether the shop's `🔁 … ✅ 200` heartbeat keeps going.

---

## Before you start

```bash
kubectl config use-context kind-k8s-networking
cilium status
kubectl get pod pod-a pod-b pod-c -o wide       # from Module 02; re-apply 02-pod-networking/manifests/pods.yaml if missing
```

The agent we'll talk to most is the one on `worker` (where `pod-a` and `pod-b` live). Make a shortcut:

```bash
CILIUM_W=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o jsonpath='{.items[0].metadata.name}')
CW="kubectl -n kube-system exec $CILIUM_W -c cilium-agent --"
$CW cilium-dbg version
```

> 💡 `$CW` is a shortcut variable: `$CW cilium-dbg ...` runs `cilium-dbg` inside that agent. Later blocks set it again on their first lines, so each one works even in a new terminal.

> 💡 Inside the agent the tool is **`cilium-dbg`** (the agent's debug CLI). On your laptop, **`cilium`** is a different tool (the installer/status CLI). Two names, two jobs.

Start Hubble's connection (it lets the `hubble` command see flows; harmless if it's already running from an earlier module):

```bash
cilium hubble port-forward &      # Hubble Relay on localhost:4245
sleep 3                           # give it a moment to start listening
hubble status
```

---

## Part 1 — Anatomy: who runs where

```bash
kubectl -n kube-system get ds,deploy -l app.kubernetes.io/part-of=cilium
kubectl -n kube-system get pods -o wide | grep -E "NAME|cilium|hubble"
```

| Part | Kind | Runs | Network | Job |
|---|---|---|---|---|
| `cilium` (agent) | DaemonSet | every node | **host** | Watches the API, compiles and loads eBPF, manages endpoints, IPAM, policy |
| `cilium-envoy` | DaemonSet | every node | **host** | L7 proxy for HTTP policy and visibility (Module 09) |
| `cilium-operator` | Deployment | 1–2 Pods | **host** | Cluster-wide chores: node IP ranges, garbage-collecting identities, LB IPAM |
| `cilium-cni` | a **binary** on each node | called by the kubelet | — | Plugs a new Pod in (Module 02). It's in `/opt/cni/bin/`, not a Pod |
| `hubble-relay`, `hubble-ui` | Deployments | anywhere | **Pod IP** | Collect and show flows (Module 08) |

```bash
docker exec k8s-networking-worker ls -l /opt/cni/bin/cilium-cni /etc/cni/net.d/
```

> 🧠 Why the agent and Envoy are **hostNetwork** but Hubble isn't: the agent *builds* the Pod network (Module 02 Step 7), Envoy must intercept traffic on the node, Hubble is just an ordinary app that reads data from the agents.

### Envoy: the L7 helper, hands-on

eBPF decides on IPs, ports and identities. It does **not** parse HTTP. When a policy has an `http:` rule, the agent tells eBPF: *"redirect connections to this port into the Envoy on this node"*. Envoy reads each request, applies the rule, and forwards or answers `403`. Connections without an L7 rule never go near Envoy.

Before any L7 rule, Envoy has nothing to do:

```bash
CILIUM_W=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o jsonpath='{.items[0].metadata.name}')
CW="kubectl -n kube-system exec $CILIUM_W -c cilium-agent --"
$CW cilium-dbg status --verbose | grep -A2 "Proxy Status"
```

```text
Proxy Status:            OK, ip 10.244.2.181, 0 redirects active on ports 10000-20000, Envoy: external
```

`Envoy: external` = it runs in the separate `cilium-envoy` DaemonSet. `0 redirects` = no traffic is being sent to it. Now apply an L7 rule that lets `pod-a` send only `GET /` to `pod-b` ([`manifests/l7-pod-b.yaml`](./manifests/l7-pod-b.yaml)):

```bash
CILIUM_W=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o jsonpath='{.items[0].metadata.name}')
CW="kubectl -n kube-system exec $CILIUM_W -c cilium-agent --"
kubectl apply -f 14-cilium-deep-dive/manifests/l7-pod-b.yaml
sleep 3
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
kubectl exec pod-a -- curl -s -o /dev/null -w "GET /        -> %{http_code}\n" http://$POD_B/
kubectl exec pod-a -- curl -s -o /dev/null -w "GET /secret  -> %{http_code}\n" http://$POD_B/secret
kubectl exec pod-a -- curl -s -o /dev/null -w "POST /       -> %{http_code}\n" -X POST http://$POD_B/
$CW cilium-dbg status --verbose | grep -A2 "Proxy Status"
```

```text
GET /        -> 200
GET /secret  -> 403
POST /       -> 403
Proxy Status:            OK, ip 10.244.2.181, 1 redirects active on ports 10000-20000, Envoy: external
```

The `403` didn't come from nginx: **Envoy** answered it (`kubectl exec pod-a -- curl -s http://$POD_B/secret` prints Envoy's `Access denied`). Compare with an **L3/L4** denial (Part 3), where the packet is silently dropped by eBPF and `curl` times out. And `1 redirects active` is the eBPF → Envoy redirect for pod-b's port 80.

Hubble shows what Envoy saw:

```bash
hubble observe --pod pod-b --protocol http --last 6
```

### 💥 Restart Envoy and watch which traffic cares

```bash
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
kubectl exec pod-a -- sh -c "for i in \$(seq 40); do curl -s -m 1 -o /dev/null -w '%{http_code} ' http://$POD_B/; sleep 0.25; done; echo" &
kubectl -n kube-system rollout restart ds/cilium-envoy
wait
kubectl -n kube-system rollout status ds/cilium-envoy
```

Watch for a short run of failures (`000`) while the Envoy on `worker` restarts: **L7-redirected traffic depends on Envoy**. Now remove the L7 rule and repeat the experiment: no failures, because without an `http:` rule the traffic never touches Envoy.

```bash
kubectl delete -f 14-cilium-deep-dive/manifests/l7-pod-b.yaml
```

> 🧠 **Design lesson:** this is why Cilium moved Envoy out of the agent into its own DaemonSet. You can restart, upgrade and size the L7 proxy separately, and L3/L4 traffic (most of it) is never affected by Envoy at all. Compare with a sidecar service mesh (Module 11): one proxy **per Pod** instead of one **per node**.

### Read the real configuration

Every Helm value you set in Module 00 ends up in one ConfigMap that the agent reads at startup:

```bash
cilium config view | grep -E "^(routing-mode|tunnel-protocol|kube-proxy-replacement|enable-l2-announcements|bpf-lb-sock-hostns-only|ipam|enable-hubble|cluster-pool|enable-wireguard) "
```

```text
bpf-lb-sock-hostns-only     true
enable-hubble               true
enable-l2-announcements     true
ipam                        kubernetes
kube-proxy-replacement      true
routing-mode                tunnel
tunnel-protocol             vxlan
```

And the agent's own, much richer, view of its state:

```bash
CILIUM_W=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o jsonpath='{.items[0].metadata.name}')
CW="kubectl -n kube-system exec $CILIUM_W -c cilium-agent --"
$CW cilium-dbg status --verbose | sed -n '1,40p'
```

Find these lines and say out loud what each means: `KubeProxyReplacement`, `Routing: Network: Tunnel [vxlan]`, `Masquerading: BPF`, `Controller Status`, `Proxy Status`, `Cluster health: 3/3 reachable`.

---

## Part 2 — Endpoints: Cilium's name for "a Pod's cable"

```bash
CILIUM_W=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o jsonpath='{.items[0].metadata.name}')
CW="kubectl -n kube-system exec $CILIUM_W -c cilium-agent --"
$CW cilium-dbg endpoint list
```

```text
ENDPOINT   POLICY (ingress)   POLICY (egress)   IDENTITY   LABELS (source:key[=value])                IPv6   IPv4           STATUS
           ENFORCEMENT        ENFORCEMENT
171        Disabled           Disabled          1          reserved:host                                                     ready
1022       Disabled           Disabled          4          reserved:health                                   10.244.2.31    ready
1479       Disabled           Disabled          21135      k8s:app=pod-a                                     10.244.2.110   ready
                                                           k8s:io.kubernetes.pod.namespace=default
2210       Disabled           Disabled          47212      k8s:app=pod-b                                     10.244.2.58    ready
                                                           k8s:io.kubernetes.pod.namespace=default
```

| Column | Meaning |
|---|---|
| `ENDPOINT` | A local ID for this cable on **this node** only |
| `IDENTITY` | A **cluster-wide** number for "Pods with exactly these security labels" |
| `POLICY ENFORCEMENT` | `Disabled` until some policy selects this Pod (default: allow all) |

Note the **reserved identities**, built into every cluster:

```bash
CILIUM_W=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o jsonpath='{.items[0].metadata.name}')
CW="kubectl -n kube-system exec $CILIUM_W -c cilium-agent --"
$CW cilium-dbg identity list | head -12
```

| ID | Name | Who |
|---|---|---|
| 1 | `reserved:host` | The node itself (and every `hostNetwork` Pod!) |
| 2 | `reserved:world` | Anything outside the cluster |
| 4 | `reserved:health` | Cilium's health-check endpoints |
| 6 | `reserved:remote-node` | Other nodes in the cluster |
| 7 | `reserved:kube-apiserver` | The API server |

> 🧠 That's why a `hostNetwork` Pod can't be isolated by a normal policy: it doesn't have its own identity, it **is** identity `1`.

---

## Part 3 — Identities in action: from labels to a map entry

Apply a policy that only lets `pod-a` reach `pod-b` on port 80 ([`manifests/allow-a-to-b.yaml`](./manifests/allow-a-to-b.yaml)):

```bash
CILIUM_W=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o jsonpath='{.items[0].metadata.name}')
CW="kubectl -n kube-system exec $CILIUM_W -c cilium-agent --"
kubectl apply -f 14-cilium-deep-dive/manifests/allow-a-to-b.yaml
sleep 3
$CW cilium-dbg endpoint list | grep -E "ENDPOINT|pod-b"
```

`pod-b`'s ingress enforcement is now **`Enabled`**. Look at the actual eBPF **policy map** the datapath checks on every packet into `pod-b`:

```bash
CILIUM_W=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o jsonpath='{.items[0].metadata.name}')
CW="kubectl -n kube-system exec $CILIUM_W -c cilium-agent --"
EP_B=$($CW cilium-dbg endpoint list -o json | jq -r '.[] | select(.status.networking.addressing[0].ipv4=="'$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')'") | .id')
ID_A=$($CW cilium-dbg endpoint list -o json | jq -r '.[] | select(.status.networking.addressing[0].ipv4=="'$(kubectl get pod pod-a -o jsonpath='{.status.podIP}')'") | .status.identity.id')
echo "pod-b endpoint=$EP_B   pod-a identity=$ID_A"
$CW cilium-dbg bpf policy get $EP_B
```

```text
POLICY   DIRECTION   LABELS (source:key[=value])   PORT/PROTO   PROXY PORT   AUTH TYPE   BYTES   PACKETS   PREFIX
Allow    Ingress     reserved:host                 ANY          NONE         disabled    0       0         0
Allow    Ingress     k8s:app=pod-a ...             80/TCP       NONE         disabled    0       0         16
Allow    Egress      reserved:unknown              ANY          NONE         disabled    0       0         0
```

That middle row **is** your YAML, compiled: *"identity of `app=pod-a` → port 80/TCP → allow"*. Now make traffic and watch its counters move:

```bash
CILIUM_W=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o jsonpath='{.items[0].metadata.name}')
CW="kubectl -n kube-system exec $CILIUM_W -c cilium-agent --"
EP_B=$($CW cilium-dbg endpoint list -o json | jq -r '.[] | select(.status.networking.addressing[0].ipv4=="'$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')'") | .id')
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
for i in 1 2 3; do kubectl exec pod-a -- curl -s -o /dev/null -w "%{http_code} " $POD_B; done; echo
kubectl exec pod-c -- curl -s -m 2 -o /dev/null $POD_B ; echo "pod-c exit=$?"   # 28 = dropped
$CW cilium-dbg bpf policy get $EP_B | grep -E "POLICY|pod-a"
```

The `PACKETS` column for the `pod-a` row went up. `pod-c` has no row → dropped.

### 💥 Change a label, change the identity

```bash
CILIUM_W=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o jsonpath='{.items[0].metadata.name}')
CW="kubectl -n kube-system exec $CILIUM_W -c cilium-agent --"
kubectl label pod pod-a team=red
sleep 3
$CW cilium-dbg endpoint list | grep -A1 "app=pod-a"
```

`pod-a` got a **new identity number** (its label set changed). Did it lose access?

```bash
CILIUM_W=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o jsonpath='{.items[0].metadata.name}')
CW="kubectl -n kube-system exec $CILIUM_W -c cilium-agent --"
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
EP_B=$($CW cilium-dbg endpoint list -o json | jq -r '.[] | select(.status.networking.addressing[0].ipv4=="'$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')'") | .id')
kubectl exec pod-a -- curl -s -o /dev/null -w "%{http_code}\n" $POD_B
$CW cilium-dbg bpf policy get $EP_B | grep pod-a
```

Still `200`. The policy says `app: pod-a`, the new identity still has that label, so the agent **automatically wrote the new identity into `pod-b`'s map**. Now remove the label the policy needs:

```bash
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
kubectl label pod pod-a app- && sleep 3
kubectl exec pod-a -- curl -s -m 2 -o /dev/null $POD_B ; echo "exit=$?"     # 28: dropped
kubectl label pod pod-a app=pod-a team-                                     # put it back
```

> 🍕 Labels are the uniform. Change the uniform, and the door's guest list updates **in under a second**, on every node, without touching a single IP address. That's identity-based security.

> ⚠️ **Production gotcha:** labels that change often (like a `version` or a timestamp) create **identity churn**: every new label combination is a new identity, pushed to every node. Cilium lets you limit which labels count (`--labels` / identity-relevant labels).

Clean up the policy:

```bash
kubectl delete -f 14-cilium-deep-dive/manifests/allow-a-to-b.yaml
```

---

## Part 4 — Connection tracking and NAT: the kernel's memory

Every connection Cilium sees gets an entry in its **conntrack** map (that's how a reply is allowed back without a rule for it):

```bash
CILIUM_W=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o jsonpath='{.items[0].metadata.name}')
CW="kubectl -n kube-system exec $CILIUM_W -c cilium-agent --"
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
kubectl exec pod-a -- curl -s -o /dev/null $POD_B
$CW cilium-dbg bpf ct list global | grep "$POD_B:80" | head -3
```

```text
TCP OUT 10.244.2.110:48216 -> 10.244.2.58:80 expires=... RxPackets=6 RxBytes=... TxPackets=6 TxBytes=... Flags=0x0013 [ RxClosing TxClosing SeenNonSyn ] RevNAT=0 SourceSecurityID=21135 ...
```

`SourceSecurityID` = `pod-a`'s identity, stored with the connection.

Traffic leaving the cluster is **masqueraded** (SNATed to the node IP) by eBPF, not iptables:

```bash
CILIUM_W=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o jsonpath='{.items[0].metadata.name}')
CW="kubectl -n kube-system exec $CILIUM_W -c cilium-agent --"
kubectl exec pod-a -- curl -s -o /dev/null -m 5 https://example.com
$CW cilium-dbg bpf nat list | grep ":443" | head -2
```

You'll see the Pod's `IP:port` mapped to the node's `172.18.0.x:port`. That's Module 03 Part 6, at the map level.

> 🧪 **Map sizes matter:** `cw cilium-dbg map list | grep -E "ct|nat"` shows the maps and how full they are. A full conntrack map drops **new** connections. It's a real production incident (the fix: `bpf-ct-global-tcp-max`, or `bpf-map-dynamic-size-ratio`).

---

## Part 5 — 💥 Kill the agent while traffic flows

Start a steady ping from `pod-a` to `pod-c` (cross-node, through VXLAN and eBPF):

<!-- test: timeout 90 -->
```bash
CILIUM_W=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o jsonpath='{.items[0].metadata.name}')
POD_C=$(kubectl get pod pod-c -o jsonpath='{.status.podIP}')
kubectl exec pod-a -- ping -i 0.2 -c 150 $POD_C | tail -3 &
sleep 2
kubectl -n kube-system delete pod $CILIUM_W        # the head chef walks out
kubectl -n kube-system get pods -l k8s-app=cilium -o wide -w   # watch it come back; Ctrl-C when Running
wait
```

```text
--- 10.244.1.96 ping statistics ---
150 packets transmitted, 150 received, 0% packet loss, time 29870ms
```

**Zero loss.** The eBPF programs and maps stay in the kernel when the agent process dies; they're pinned in `/sys/fs/bpf`. While the agent is down: existing traffic flows, but **new Pods can't get networking and policy changes wait**. When it starts again, it reads the maps back and carries on.

> 🧠 That's a design principle worth remembering: **control plane down ≠ data plane down.** Same for kube-apiserver: if it dies, running Pods keep serving.

The agent Pod has a new name now. Every block below looks it up again on its first lines, so nothing to do; see for yourself:

```bash
CILIUM_W=$(kubectl -n kube-system get pod -l k8s-app=cilium --field-selector spec.nodeName=k8s-networking-worker -o jsonpath='{.items[0].metadata.name}')
echo "the agent on worker is now: $CILIUM_W"
```

---

## Part 6 — Tunnel → native routing, live

Module 03 told you about native routing. Now you'll switch to it. In kind, all nodes sit on one Docker network, so each node can route Pod traffic to the others directly.

**Before:** look at a node's routes and the wire:

```bash
docker exec k8s-networking-worker ip route | grep 10.244
```

```text
10.244.0.0/24 via 10.244.2.181 dev cilium_host proto kernel src 10.244.2.181 mtu 1450
10.244.1.0/24 via 10.244.2.181 dev cilium_host proto kernel src 10.244.2.181 mtu 1450
10.244.2.0/24 via 10.244.2.181 dev cilium_host proto kernel src 10.244.2.181
```

Everything remote goes to `cilium_host` (then eBPF wraps it in VXLAN).

**Switch:**

```bash
cilium upgrade --version 1.20.3 --reuse-values \
  --set routingMode=native \
  --set autoDirectNodeRoutes=true \
  --set ipv4NativeRoutingCIDR=10.244.0.0/16
kubectl -n kube-system rollout restart ds/cilium
kubectl -n kube-system rollout status ds/cilium
cilium config view | grep -E "^(routing-mode|auto-direct-node-routes) "
```

| Flag | Meaning |
|---|---|
| `routingMode=native` | No tunnel: send Pod packets as they are |
| `autoDirectNodeRoutes=true` | Each agent writes "Pod range of node X → via node X's IP" routes (works when nodes share an L2 network, like kind) |
| `ipv4NativeRoutingCIDR` | "Packets to this range are Pod traffic: **don't** masquerade them" |

**After:**

```bash
docker exec k8s-networking-worker ip route | grep 10.244
```

```text
10.244.0.0/24 via 172.18.0.3 dev eth0 proto kernel
10.244.1.0/24 via 172.18.0.2 dev eth0 proto kernel
10.244.2.0/24 via 10.244.2.181 dev cilium_host proto kernel src 10.244.2.181
```

Remote Pod ranges now point **straight at the other node's IP**. This is the same idea as Calico's BGP routes in Module 13, except here the agents learn the ranges from the Kubernetes API instead of BGP. Capture it:

```bash
POD_C=$(kubectl get pod pod-c -o jsonpath='{.status.podIP}')
docker exec k8s-networking-worker sh -c 'command -v tcpdump || (apt-get update -qq && apt-get install -y -qq tcpdump)' >/dev/null
docker exec k8s-networking-worker timeout 5 tcpdump -ni eth0 -c 2 icmp &
sleep 1; kubectl exec pod-a -- ping -c1 $POD_C; wait
```

```text
IP 10.244.2.110 > 10.244.1.96: ICMP echo request ...
IP 10.244.1.96 > 10.244.2.110: ICMP echo reply ...
```

No `UDP 8472`, no outer header. Pod IPs on the wire, 50 bytes saved per packet.

**Switch back** (the rest of the course assumes VXLAN):

```bash
cilium upgrade --version 1.20.3 --reuse-values \
  --set routingMode=tunnel --set tunnelProtocol=vxlan --set autoDirectNodeRoutes=false
kubectl -n kube-system rollout restart ds/cilium && kubectl -n kube-system rollout status ds/cilium
cilium config view | grep -E "^routing-mode "
```

> ⚠️ **Production gotcha:** native routing in a cloud VPC needs the cloud to know Pod ranges (route tables, or the cloud's own IPAM like AWS ENI mode). `autoDirectNodeRoutes` only works when nodes share one L2 segment.

---

## Part 7 — WireGuard: encrypt every Pod-to-Pod packet

First, prove traffic is **readable** on the wire today. Serve a "secret" from `pod-c` and sniff the node's `eth0`:

```bash
docker exec k8s-networking-worker sh -c 'command -v tcpdump || (apt-get update -qq && apt-get install -y -qq tcpdump)' >/dev/null   # tcpdump on the node (Part 6 installs it too)
POD_C=$(kubectl get pod pod-c -o jsonpath='{.status.podIP}')
kubectl exec pod-c -- sh -c 'echo "the secret sauce is pineapple" > /usr/share/nginx/html/secret.txt'
docker exec k8s-networking-worker timeout 6 tcpdump -ni eth0 -A "udp port 8472" 2>/dev/null | grep -m1 pineapple &
sleep 1; kubectl exec pod-a -- curl -s $POD_C/secret.txt; wait
```

```text
the secret sauce is pineapple
...the secret sauce is pineapple    ← tcpdump read it from inside the VXLAN packet
```

Turn on WireGuard:

```bash
CILIUM_W=$(kubectl -n kube-system get pod -l k8s-app=cilium --field-selector spec.nodeName=k8s-networking-worker -o jsonpath='{.items[0].metadata.name}')
CW="kubectl -n kube-system exec $CILIUM_W -c cilium-agent --"
cilium upgrade --version 1.20.3 --reuse-values \
  --set encryption.enabled=true --set encryption.type=wireguard
kubectl -n kube-system rollout restart ds/cilium && kubectl -n kube-system rollout status ds/cilium
# the restart replaced the agent Pod: look up its new name
CILIUM_W=$(kubectl -n kube-system get pod -l k8s-app=cilium --field-selector spec.nodeName=k8s-networking-worker -o jsonpath='{.items[0].metadata.name}')
CW="kubectl -n kube-system exec $CILIUM_W -c cilium-agent --"
$CW cilium-dbg encrypt status
docker exec k8s-networking-worker ip -br link show cilium_wg0
```

```text
Encryption: Wireguard
Interface: cilium_wg0
	Public key: Zm9v...=
	Number of peers: 2
cilium_wg0   UNKNOWN
```

Sniff again:

```bash
POD_C=$(kubectl get pod pod-c -o jsonpath='{.status.podIP}')
docker exec k8s-networking-worker timeout 6 tcpdump -ni eth0 -c 4 "udp port 51871" &
sleep 1; kubectl exec pod-a -- curl -s $POD_C/secret.txt; wait
docker exec k8s-networking-worker timeout 6 tcpdump -ni eth0 -A 2>/dev/null | grep -a pineapple | wc -l &   # lines containing the secret
sleep 1; kubectl exec pod-a -- curl -s $POD_C/secret.txt; wait
```

Packets now travel on **UDP 51871** (Cilium's WireGuard port), and `grep` finds **0** pineapples. Your apps changed nothing.

> 🧠 Each agent generates a key pair and publishes the public key on its `CiliumNode` object, as the annotation `network.cilium.io/wg-pub-key` (`kubectl get ciliumnode -o yaml | grep wg-pub-key`). Peers are configured from those. No certificates to manage.

Turn it off again (it costs CPU on a laptop):

```bash
cilium upgrade --version 1.20.3 --reuse-values --set encryption.enabled=false
kubectl -n kube-system rollout restart ds/cilium && kubectl -n kube-system rollout status ds/cilium
```

> 💡 If `cilium_wg0` never appears, your kernel lacks WireGuard (`docker exec k8s-networking-worker modprobe wireguard`). Most Linux kernels ≥ 5.6 and Docker Desktop have it.

---

## Part 8 — The socket load balancer: the Service IP that never leaves

In Module 00 we set `socketLB.hostNamespaceOnly=true`. From the **node** (host namespace), Cilium rewrites a Service IP to a backend **inside `connect()`**, before a single packet exists.

```bash
docker exec k8s-networking-worker sh -c 'command -v tcpdump || (apt-get update -qq && apt-get install -y -qq tcpdump)' >/dev/null   # tcpdump on the node (Part 6 installs it too)
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
kubectl expose pod pod-b --name pod-b-svc --port 80
SVC=$(kubectl get svc pod-b-svc -o jsonpath='{.spec.clusterIP}')
docker exec k8s-networking-worker timeout 6 tcpdump -ni any -c 4 "host $SVC or host $POD_B" &
sleep 1; docker exec k8s-networking-worker curl -s -o /dev/null -w "%{http_code}\n" $SVC; wait
```

```text
200
IP 10.244.2.181.51220 > 10.244.2.58.80: Flags [S], ...
IP 10.244.2.58.80 > 10.244.2.181.51220: Flags [S.], ...
```

You asked for `$SVC`, but **every packet** goes to `pod-b`'s real IP. The Service IP **never appears**, not even on the first SYN: the eBPF program on the `connect()` system call changed the address before TCP started.

Now from **inside a Pod**:

```bash
SVC=$(kubectl get svc pod-b-svc -o jsonpath='{.spec.clusterIP}')
kubectl exec pod-a -- sh -c "timeout 4 tcpdump -ni eth0 -c 2 tcp port 80 & sleep 1; curl -s -o /dev/null $SVC; wait"
```

Inside a Pod you **do** see `$SVC` (packets leave with the Service IP; eBPF on the `lxc` cable translates them). That's what `hostNamespaceOnly` means, and why Linkerd's proxy (Module 11) can still see which Service you called.

> 🧪 Want to see the `connect()` rewrite happen? Module 15 Lab 1 traces every new connection from the kernel. Run it on the node and curl the Service from the node: the kernel reports the **Pod IP** as the destination.

```bash
kubectl delete svc pod-b-svc
```

---

## Part 9 — The operator's toolbox

| Question | Command |
|---|---|
| Is Cilium healthy everywhere? | `cilium status`, `cw cilium-dbg status --verbose` |
| Can every node reach every node? | `cw cilium-health status` |
| What's dropping, live, on this node? | `cw cilium-dbg monitor --type drop` |
| Why was it dropped? (cluster-wide) | `hubble observe --verdict DROPPED` |
| Which Pod/identity is this IP? | `cw cilium-dbg bpf ipcache get <ip>`, `cw cilium-dbg identity get <id>` |
| What does the policy map say? | `cw cilium-dbg bpf policy get <endpoint>` |
| Service → backends in eBPF | `cw cilium-dbg service list`, `cw cilium-dbg bpf lb list` |
| Full end-to-end test | `cilium connectivity test` |
| Collect everything for a bug report | `cilium sysdump` (a zip of logs, maps, configs, from every node) |

Try `cilium-health`, you haven't seen it yet:

```bash
CILIUM_W=$(kubectl -n kube-system get pod -l k8s-app=cilium --field-selector spec.nodeName=k8s-networking-worker -o jsonpath='{.items[0].metadata.name}')
CW="kubectl -n kube-system exec $CILIUM_W -c cilium-agent --"
$CW cilium-health status
```

```text
Cluster health:   3/3 reachable
  k8s-networking-worker (localhost):  Host connectivity: ICMP to stack: OK, HTTP to agent: OK  Endpoint connectivity: ...
```

Every agent constantly probes every other node **and** a health endpoint on it (identity `4`). When "some Pods can't reach some nodes", this table tells you which pairs are broken.

---

## ✅ Recap

- The **agent** (hostNetwork DaemonSet) is the control plane on each node. The **datapath** is eBPF programs + maps in the kernel. Agent down ≠ traffic down.
- An **identity** is a cluster-wide number for a set of security labels. Policies compile into per-endpoint **policy maps** keyed by identity + port. Change labels → new identity → maps update everywhere.
- **Reserved identities**: `host` (1), `world` (2), `health` (4), `remote-node` (6), `kube-apiserver` (7). `hostNetwork` Pods are `host`.
- **Conntrack** and **NAT** live in eBPF maps; full maps drop new connections.
- **Tunnel** sends Pod routes to `cilium_host` + VXLAN; **native** routes Pod ranges straight to node IPs.
- **WireGuard** encrypts node-to-node Pod traffic with zero app changes (UDP 51871).
- The **socket LB** rewrites Service IPs inside `connect()` in the host namespace: the ClusterIP never hits the wire.

<details>
<summary><b>🧠 Quiz (click to see answers)</b></summary>

1. **The Cilium agent on node-3 crashloops for 10 minutes. What still works, and what doesn't?**
   Existing traffic and already-programmed policy keep working (eBPF stays in the kernel). New Pods on node-3 can't get networking, and policy/Service changes don't reach node-3 until the agent is back.
2. **You add a `build-id` label with a new value on every deploy. Why might Cilium's operator complain about identities?**
   Every new label combination creates a new identity, which must be allocated and pushed to every node: identity churn. Exclude such labels from identity.
3. **A policy allows `app=frontend` to `api`. You relabel a frontend Pod to `app=frontend-v2`. What happens to its connections to `api`?**
   It gets a new identity that no longer matches the policy, so new packets to `api` are dropped.
4. **On a native-routing cluster, which route sends traffic to node B's Pods?**
   `<node B's Pod CIDR> via <node B's IP> dev eth0`.
5. **You tcpdump a node while running `curl <ClusterIP>` on the node itself, and never see the ClusterIP. Bug?**
   No. The socket load balancer replaced it with a backend IP inside `connect()`.
6. **Which UDP ports would you open between nodes for Cilium VXLAN and for Cilium WireGuard?**
   8472 (VXLAN) and 51871 (WireGuard).

</details>

---

**Next →** [Module 15: eBPF with Python — Build Your Own Network X-Ray](../15-ebpf-python/README.md)
