# Module 03 — Pod to Pod: Same Node, Across Nodes, and the VXLAN Envelope

> **Goal:** send traffic between Pods and **watch every hop**: on the same node, then across nodes through a VXLAN tunnel. You'll capture real packets on the wire and find the Pod's **security identity** hidden inside the tunnel header.

![Pod to Pod across nodes](../docs/images/pod-to-pod-cross-node.svg)

> 📥 **Landed here directly?** Get the course code first; every command below runs from the repository root:
>
> ```bash
> git clone https://github.com/vellankikoti/k8s-networking-zero-to-hero.git
> cd k8s-networking-zero-to-hero
> ```
>
> No cluster yet? Build it in [Module 00](../00-setup/README.md): install each tool by hand (Step 1), then create the cluster (Steps 2–6). Already know how? `./scripts/setup-cluster.sh` does Steps 3–5 in one go.

---

> 🎬 **See it move first:** [Pod to Pod on one node](https://network.learnk8s.in/animations/#same-node) · [Pod to Pod across nodes](https://network.learnk8s.in/animations/#cross-node). Step through the packet's journey and watch its headers change, then come back and prove it here. (Offline: open `docs/animations/index.html` from your clone.)

## What you will learn

- [ ] How a packet goes from Pod A to Pod B **on the same node** (no bridge!)
- [ ] How a packet crosses to **another node** using **VXLAN** encapsulation
- [ ] How to capture traffic with `tcpdump` on a node (`kubectl debug node/...`)
- [ ] What the **ipcache** BPF map is: Cilium's address book of the whole cluster
- [ ] Why the Pod MTU is **1450**, and what **encapsulation overhead** means
- [ ] **Tunnel** vs **native routing** — the two ways CNIs connect nodes

---

## The story: in-house runner vs. international courier ✉️

- **Same node:** Pod A hands a letter to the building's runner (eBPF). The runner looks up the room in the building's directory and walks it straight there. Seconds.
- **Different node:** the letter is for a building in another city. The runner puts the **whole letter inside a courier envelope** addressed from *this building* to *that building* (**VXLAN encapsulation**). The courier only reads the envelope. At the destination, the envelope is opened and the original letter is delivered — untouched, still showing Pod A as the sender.

---

## 🎙️ Watch it live

> 🧭 **See this module as an animation first:** the [Network Explorer](https://network.learnk8s.in/explorer/) follows one request through the cluster (steps 7–9, the VXLAN envelope).

Keep the **live network console** open next to your terminal while you do this module: run `./scripts/visual-lab.sh up` from the course folder and open <http://localhost:8080> ([what it is](../big-picture/README.md#stop-0-build-the-lab-5-minutes)). Every connection your commands cause shows up there as one plain-English line. Press **— mark —** before a command to see exactly what *that* command did.

- Every `🚇 across nodes` line is a packet that went into the **VXLAN tunnel** you'll open up in this module; every `🏠 same node` line never left its node.
- **🦈 Wiring tab:** each node has a `cilium_vxlan` interface: the tunnel's mouth.
- For the packets themselves, this module's tcpdump steps show the envelope inside the envelope.

---

## Before you start

You need `pod-a`, `pod-b`, `pod-c` from Module 02:

```bash
kubectl apply -f 02-pod-networking/manifests/pods.yaml
kubectl wait --for=condition=Ready pod/pod-a pod/pod-b pod/pod-c --timeout=120s
kubectl get pods -o wide

POD_A=$(kubectl get pod pod-a -o jsonpath='{.status.podIP}')
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
POD_C=$(kubectl get pod pod-c -o jsonpath='{.status.podIP}')
echo "pod-a=$POD_A (worker)  pod-b=$POD_B (worker)  pod-c=$POD_C (worker2)"
```

And Hubble's port-forward running in the background (it lets the `hubble` CLI talk to the cluster):

```bash
cilium hubble port-forward &
sleep 3                           # give the port-forward a moment to start listening
hubble status
```

---

## Part 1 — Same node: pod-a → pod-b

![Pod to Pod on the same node](../docs/images/pod-to-pod-same-node.svg)

```bash
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
kubectl exec pod-a -- ping -c3 $POD_B
kubectl exec pod-a -- curl -s $POD_B | grep title
```

Now ask **Hubble** what happened to those packets:

```bash
hubble observe --from-pod default/pod-a --to-pod default/pod-b --last 5
```

```text
default/pod-a (ID:21135) -> default/pod-b (ID:29090) to-endpoint FORWARDED (ICMPv4 EchoRequest)
default/pod-a:44312 (ID:21135) -> default/pod-b:80 (ID:29090) to-endpoint FORWARDED (TCP Flags: SYN)
```

**`to-endpoint`** = Cilium delivered the packet directly to the destination Pod's device. Step by step:

1. The packet leaves `pod-a`'s `eth0` and pops out of its `lxc…` device on the node.
2. Cilium's eBPF program on that device (`cil_from_container`) looks up `$POD_B` in its **endpoint map**: *"local Pod, interface #X"*.
3. It checks policy (none yet = allow), then **redirects** the packet straight to `pod-b`'s device with a special kernel helper (`bpf_redirect_peer`). No Linux bridge, no `iptables`, no trip through the host's IP stack.

See the endpoint map (the "building directory"):

```bash
CILIUM_WORKER=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o name)
kubectl -n kube-system exec $CILIUM_WORKER -c cilium-agent -- cilium-dbg bpf endpoint list
```

```text
IP ADDRESS       LOCAL ENDPOINT INFO
10.244.2.110:0   id=797  sec_id=21135 flags=0x0000 ifindex=75 mac=5E:43:...  nodemac=A2:B5:...
10.244.2.201:0   id=2046 sec_id=29090 flags=0x0000 ifindex=79 mac=...       nodemac=...
```

Each local Pod: its **IP**, **identity** (`sec_id`), the **interface index** to deliver to, its **MAC** and the `lxc` MAC (`nodemac`). That's everything eBPF needs to hand-deliver a packet.

---

## Part 2 — Different node: pod-a → pod-c

```bash
POD_C=$(kubectl get pod pod-c -o jsonpath='{.status.podIP}')
kubectl exec pod-a -- ping -c3 $POD_C
hubble observe --from-pod default/pod-a --to-pod default/pod-c --protocol icmp --last 4
```

```text
default/pod-a (ID:21135) -> default/pod-c (ID:4760) to-overlay  FORWARDED (ICMPv4 EchoRequest)
default/pod-a (ID:21135) -> default/pod-c (ID:4760) to-endpoint FORWARDED (ICMPv4 EchoRequest)
```

(The two lines come from two different nodes, so their order may be swapped.)

Two events this time:

- **`to-overlay`** (seen on `worker`): the packet was put into the **VXLAN tunnel**.
- **`to-endpoint`** (seen on `worker2`): it came out of the tunnel and was delivered to `pod-c`.

### How did `worker` know where `pod-c` lives? The ipcache

Cilium keeps a cluster-wide address book in a BPF map called the **ipcache**: for every IP → its **identity** and **which node** (tunnel endpoint) it's on.

```bash
CILIUM_WORKER=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o name)
POD_C=$(kubectl get pod pod-c -o jsonpath='{.status.podIP}')
kubectl -n kube-system exec $CILIUM_WORKER -c cilium-agent -- cilium-dbg bpf ipcache get $POD_C
```

```text
10.244.1.96 maps to identity identity=4760 encryptkey=0 tunnelendpoint=172.18.0.2 flags=hastunnel
```

Read it like this: *"`pod-c` has identity 4760 and lives behind node `172.18.0.2` (`worker2`), reachable through the tunnel."* Compare with a local Pod:

```bash
CILIUM_WORKER=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o name)
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
kubectl -n kube-system exec $CILIUM_WORKER -c cilium-agent -- cilium-dbg bpf ipcache get $POD_B
```

```text
10.244.2.201 maps to identity identity=29090 encryptkey=0 tunnelendpoint=0.0.0.0 flags=<none>
```

`tunnelendpoint=0.0.0.0` → "it's right here, no tunnel needed".

---

## Part 3 — Catch the envelope on the wire 📦

Let's `tcpdump` **on `worker2`'s network card** while `pod-a` talks to `pod-c`. Open a second terminal and start a capture in a debug Pod attached to the node's network:

<!-- test: timeout 60 -->
```bash
# Terminal 2: capture VXLAN traffic (UDP port 8472) on worker2's eth0
kubectl debug node/k8s-networking-worker2 -it --profile=sysadmin --image=nicolaka/netshoot \
  -- tcpdump -nni eth0 -c 6 udp port 8472
```

```bash
# Terminal 1: make some traffic
POD_C=$(kubectl get pod pod-c -o jsonpath='{.status.podIP}')
kubectl exec pod-a -- curl -s -o /dev/null -w "%{http_code}\n" $POD_C      # 200
```

Terminal 2 shows (each packet printed as **outer** header, then **inner** packet):

```text
IP 172.18.0.4.59324 > 172.18.0.2.8472: VXLAN, flags [I] (0x08), vni 21135
IP 10.244.2.110.60736 > 10.244.1.96.80: Flags [S], seq 212642464, win 64860, length 0
IP 172.18.0.2.52917 > 172.18.0.4.8472: VXLAN, flags [I] (0x08), vni 4760
IP 10.244.1.96.80 > 10.244.2.110.60736: Flags [S.], seq 103740139, ack 212642465, length 0
...
IP 10.244.2.110.60736 > 10.244.1.96.80: Flags [P.], seq 1:77, length 76: HTTP: GET / HTTP/1.1
```

Unwrap it:

| Layer | Value | Who wrote it |
|---|---|---|
| Outer IP | `172.18.0.4 → 172.18.0.2` (node → node) | `cilium_vxlan` on `worker` |
| Outer UDP | destination port **8472** (Cilium's VXLAN port) | `cilium_vxlan` |
| VXLAN header | **`vni 21135`** | Cilium |
| Inner IP | `10.244.2.110 → 10.244.1.96` (Pod → Pod, untouched!) | `pod-a` |
| Inner TCP | `SYN`, then the HTTP `GET /` | `curl` in `pod-a` |

🤯 **Look at the VNI: `21135`.** That's `pod-a`'s **security identity** from Module 02. Reply packets carry `vni 4760` = `pod-c`'s identity. Cilium smuggles the sender's identity inside the envelope, so the receiving node knows **who** sent the packet without trusting the IP address. That's how policy works across nodes (Module 09).

Clean up the debug Pod (it's named `node-debugger-...`):

```bash
kubectl get pods -o name | grep node-debugger | xargs -r kubectl delete
```

> 💡 **Tip:** add `-A` to `tcpdump` to print packet contents as text. Plain HTTP between Pods is **readable by anyone on the wire**. Remember that for Module 11 (Linkerd mTLS), where we'll do this again and see only gibberish.

---

## Part 4 — MTU: why 1450?

A normal Ethernet packet carries up to **1500 bytes** (the **MTU**, Maximum Transmission Unit). VXLAN adds an envelope of **50 bytes** (outer Ethernet 14 + outer IP 20 + UDP 8 + VXLAN 8). If a Pod sent a full 1500-byte packet, the wrapped one would be 1550 bytes — too big for the wire.

So Cilium tells Pods to keep packets at **1450** via the route:

```bash
kubectl exec pod-a -- ip route
```

```text
default via 10.244.2.181 dev eth0 mtu 1450
```

Try it: the largest ping payload that fits in 1450 bytes is 1450 − 20 (IP) − 8 (ICMP) = **1422**:

<!-- test: fails -->
```bash
POD_C=$(kubectl get pod pod-c -o jsonpath='{.status.podIP}')
kubectl exec pod-a -- ping -c1 -M do -s 1422 $POD_C   # works
kubectl exec pod-a -- ping -c1 -M do -s 1423 $POD_C   # "ping: sendmsg: Message too large"
```

> 🔥 **Real-world war story:** when MTU is misconfigured, small requests work but large ones (file uploads, big JSON, TLS handshakes with long certificate chains) **hang forever**. If "it works with curl but the big request times out", think MTU.

---

## Part 5 — Tunnel vs. native routing

| | **Tunnel (VXLAN/Geneve)** — what we use | **Native routing** |
|---|---|---|
| How | Wrap Pod packets in node-to-node UDP packets | The network itself knows how to route Pod CIDRs (BGP, cloud route tables) |
| Needs from the network | Nothing: nodes only need to reach each other | Routes for every Pod CIDR |
| Overhead | 50 bytes per packet, a bit of CPU | None |
| Typical use | Laptops, kind, simple clusters, overlays across clouds | Cloud VPC CNIs, bare metal with BGP, performance-critical |
| Cilium setting | `routing-mode: tunnel`, `tunnel-protocol: vxlan` | `routing-mode: native` + `ipv4-native-routing-cidr` |

```bash
cilium config view | grep -E "^(routing-mode|tunnel-protocol) "
```

---

## Part 6 — Bonus: Pod → outside world

```bash
kubectl exec pod-a -- curl -sI https://example.com | head -1
```

The packet leaves the cluster with the **node's** IP as source (Pods' `10.244.x.x` addresses mean nothing on the internet). Cilium does this **masquerading** (source NAT) in eBPF — the same job your `iptables MASQUERADE` rule did in Module 01.

---

## ✅ Recap

- **Same node:** eBPF on the sender's `lxc` looks up the endpoint map and **redirects** straight to the receiver. Hubble: `to-endpoint`.
- **Different node:** eBPF looks up the **ipcache** (IP → identity + node), wraps the packet in **VXLAN** (UDP 8472) and sends it node-to-node. Hubble: `to-overlay`.
- The **inner packet is untouched**: the receiver sees the real Pod IP (no NAT).
- Cilium puts the **sender's identity in the VXLAN VNI**.
- VXLAN costs 50 bytes → Pod MTU **1450**.

<details>
<summary><b>🧠 Quiz (click to see answers)</b></summary>

1. **Which UDP port does Cilium's VXLAN use?** 8472.
2. **In a tcpdump on the wire between nodes, which IPs are on the outer header?** The two **node** IPs (`172.18.0.x`).
3. **What does `tunnelendpoint=172.18.0.2` in the ipcache mean?** The IP lives on the node `172.18.0.2`; reach it through the tunnel.
4. **Small API calls work, large uploads hang. First suspect?** MTU (fragmentation/blackholing of big packets).
5. **What is the VNI in Cilium's VXLAN header?** The source endpoint's security identity.

</details>

---

**Next →** [Module 04: Why Pod IPs Break — The Trouble, Live](../04-why-pod-ips-break/README.md)
