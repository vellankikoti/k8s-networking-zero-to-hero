# The Big Picture: Kubernetes Networking in 45 Minutes 🗺️

> **Goal:** before any deep dive, *see* the whole thing once. In 7 short stops you'll watch a real cluster's network from the outside in: the machines, the cables, the packets, the switchboard, the phone book, the locked doors and the front door. Every stop is **watch → see it live → one command → one sentence to remember**. After this, every deep module is just zooming into a stop you've already seen.

![The big picture](../docs/images/big-picture.svg)

---

> 🧭 **Want to see it before you build it?** The [Network Explorer](https://network.learnk8s.in/explorer/) follows one request through the cluster, hop by hop, on a map with the official Kubernetes icons (8 minutes, nothing to install). Then come back and do it for real.

## How this tour works

Every stop has the same four parts. Do them in order; each takes a minute or two.

| | | |
|---|---|---|
| 🎬 **Watch** | A 60-second animation of the idea | so your brain has a picture first |
| 👀 **See it live** | The same thing in a real UI, on your cluster | so it's real, not a diagram |
| ⌨️ **Do it** | One or two commands | so your hands know it |
| 🧠 **Remember** | One sentence | the thing to keep forever |

Your window into the network is **one page**, the live network console. It puts three open-source tools together:

| Part of the console | Shows | Like |
|---|---|---|
| 🎙️ **The story** (main view) | every connection, one plain-English line: who → whom, same node or tunnel, the HTTP answer, DNS, 🚫 blocked and why | a sports commentator |
| 📡 **Radar** tab | the live traffic map: who calls whom, how often, how fast, and what was dropped; plus the topology of every Service and Pod | an air-traffic control screen |
| 🛰️ **Hubble UI** tab | Hubble's own map and flow table, red when dropped | the security cameras |
| 🦈 **Wiring** tab (Edgeshark) | every node, Pod, cable and switch | an X-ray of the building |

Plus 🔬 **termshark** in your terminal for the **packets** themselves, byte by byte: a stethoscope on one wire.

![The live network console: every connection as one line, with the Hubble UI map beside it](../docs/images/live/console-with-map.png)

---

## Stop 0 — Build the lab (5 minutes)

You need Docker. Then, from the course folder:

```bash
./scripts/install-prereqs.sh     # the tools (skips the ones you have)
./scripts/setup-cluster.sh       # a 3-node cluster with Cilium, ~3 minutes
```

> This tour uses the **speed run** to build the cluster so you can see the big picture first. [Module 00](../00-setup/README.md) builds the same cluster by hand and explains every step; do it right after the tour.

Start some apps to look at: three test Pods, a **kitchen** (3 cooks) behind a **Service**, and a **pizza-shop** that orders from it every second:

```bash
kubectl apply -f 02-pod-networking/manifests/pods.yaml \
              -f 04-why-pod-ips-break/manifests/ \
              -f 05-services/manifests/kitchen-clusterip.yaml
kubectl set env deploy/pizza-shop KITCHEN_URL=http://kitchen
kubectl scale deploy/kitchen --replicas=3
kubectl rollout status deploy/kitchen deploy/pizza-shop
kubectl get pods -o wide
```

Open your window:

```bash
./scripts/visual-lab.sh up
```

Check that it answers, then open **<http://localhost:8080>** and keep it open next to your terminal for the whole tour:

```bash
curl -s http://localhost:8080 | grep -o "Live network console"
# Radar takes a few seconds to start (the first time, Docker also downloads it):
for i in $(seq 60); do curl -sf -o /dev/null http://localhost:9280 && break; sleep 2; done
curl -sf -o /dev/null http://localhost:9280 && echo "📡 Radar answers on http://localhost:9280"
```

 In a browser lab (Killercoda, iximiuz Labs) run `ADDRESS=0.0.0.0 ./scripts/visual-lab.sh up` instead and open port 8080 in the lab's port menu.

You'll already see the story moving: the pizza-shop orders from the kitchen every second, folded into one `🔁 … ×10 more` line every 10 seconds. Press **— mark —** before any command below to see exactly what *that* command caused.

---

## Stop 1 — Your "cluster" is three containers 🏢

🎬 **Watch:** [Where a Pod IP comes from](https://network.learnk8s.in/animations/#pod-ip)

👀 **See it live:** in the console, open the **🦈 Wiring** tab, click Edgeshark's **refresh** button, then scroll to the bottom. Your laptop has a bridge called `br-… (~kind)`, a virtual switch, with one cable to each of your 3 "machines":

![Edgeshark: the host's kind bridge with one cable per node](../docs/images/live/edgeshark-host-bridge.png)

⌨️ **Do it:**

```bash
docker ps --format 'table {{.Names}}\t{{.Status}}'
kubectl get nodes -o wide
```

The three node names in `kubectl` are the three containers in `docker ps`. Each got an IP (`172.18.0.x`) from Docker's `kind` network: that's the bridge in the picture.

🧠 **Remember:** *A Kubernetes node is just a machine on a network. In kind, a "machine" is a container plugged into a virtual switch.*

🔎 Go deeper: [Module 00](../00-setup/README.md), [Module 01](../01-linux-networking/README.md) (build the switch and cables yourself)

---

## Stop 2 — A Pod is a box with one cable 🔌

🎬 **Watch:** [Pod to Pod on one node](https://network.learnk8s.in/animations/#same-node)

👀 **See it live:** in the **🦈 Wiring** tab, look at the `k8s-networking-worker` node. Every `lxc…` interface on the node is wired (green line) to one Pod's `eth0`: one end of the cable is inside the Pod, the other end is on the node. `cilium_host` is the node's "gateway", `cilium_vxlan` is the tunnel to the other nodes.

![Edgeshark: each Pod's eth0 wired to an lxc interface on its node](../docs/images/live/edgeshark-node-to-pods.png)

⌨️ **Do it:** ask `pod-a` what it sees, then find the other end of its cable on the node:

```bash
kubectl exec pod-a -- ip -br addr                     # pod-a: just lo and eth0, with ONE IP
IFINDEX=$(kubectl exec pod-a -- cat /sys/class/net/eth0/iflink)
docker exec k8s-networking-worker ip -o link | awk -F': ' -v i=$IFINDEX '$1==i {print "the node end of pod-a'"'"'s cable:", $2}'
```

🧠 **Remember:** *Every Pod gets its own private network (a namespace), one IP, and one virtual cable (a veth pair) to its node.*

🔎 Go deeper: [Module 02](../02-pod-networking/README.md) (`eth0`, routes, the pause container), [Module 03](../03-pod-to-pod/README.md) (across nodes, the VXLAN envelope)

---

## Stop 3 — Traffic is just packets you can read 🔬

🎬 **Watch:** [Pod to Pod across nodes](https://network.learnk8s.in/animations/#cross-node)

👀 **See it live:** put a stethoscope on `pod-b`'s cable. This opens **termshark** (Wireshark in your terminal) in a debug container that shares `pod-b`'s network:

<!-- test: skip opens a full-screen terminal UI (press q, then Enter, to quit) -->
```bash
kubectl debug pod-b -it --profile=netadmin --image=nicolaka/netshoot --target=nginx \
  --env=TERM=xterm-256color -- termshark -i eth0 -f "tcp port 80"
```

⌨️ **Do it:** in a **second terminal**, send `pod-b` three requests:

```bash
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
for i in 1 2 3; do kubectl exec pod-a -- curl -s -o /dev/null -w "%{http_code}\n" http://$POD_B/; done
```

In the console, each request is **one** line: `📦 pod-a ─▶ 📦 pod-b :80   🏠 same node (worker)  🔌 connecting`. termshark shows what that one line is made of, one row per packet (a real capture from this cluster):

```text
 No.  Source        Dest          Proto  Info
 25   10.244.1.245  10.244.1.34   TCP    59488 → 80 [SYN]          ← "can we talk?"
 26   10.244.1.34   10.244.1.245  TCP    80 → 59488 [SYN, ACK]     ← "yes"
 27   10.244.1.245  10.244.1.34   TCP    59488 → 80 [ACK]          ← "great"   (the 3-way handshake)
 28   10.244.1.245  10.244.1.34   HTTP   GET / HTTP/1.1            ← the request
 32   10.244.1.34   10.244.1.245  HTTP   HTTP/1.1 200 OK           ← the answer
 34   10.244.1.245  10.244.1.34   TCP    59488 → 80 [FIN, ACK]     ← "bye"
```

Use the arrow keys to pick a packet: the middle pane decodes every header (Ethernet → IP → TCP → HTTP), the bottom pane shows the raw bytes. Press `q` to quit.

🧠 **Remember:** *Every request is a handful of packets, and you can always look at them. When something is "broken", go and read the packets.*

🔎 Go deeper: [Module 03](../03-pod-to-pod/README.md) (VXLAN, MTU), [Module 07](../07-ebpf-mastery/README.md) (eBPF: where Cilium handles each packet)

---

## Stop 4 — Pods die. Services don't. ☎️

🎬 **Watch:** [How a Service IP works](https://network.learnk8s.in/animations/#service)

👀 **See it live:** the console's story says `📦 pizza-shop ─▶ 🍽️ kitchen-… (a Pod of Service 'kitchen')`, and the kitchen Pod's name changes from call to call. In the **📡 Radar** tab the same calls appear as a live map edge with their count and latency; the **🛰️ Hubble UI** tab shows `pizza-shop → kitchen` (port 80, HTTP) and the flow table filling with `forwarded`:

![Hubble UI: pizza-shop calling kitchen, live](../docs/images/live/hubble-ui-service-map.png)

⌨️ **Do it:** the shop calls the **Service name** `kitchen`, never a Pod. Fire a cook mid-service and check that no order failed:

```bash
kubectl logs deploy/pizza-shop --tail=3
kubectl delete $(kubectl get pod -l app=kitchen -o name | head -1)    # fire one cook
sleep 5
kubectl logs deploy/pizza-shop --tail=6                               # still ✅: the other cooks took over
kubectl get endpointslices -l kubernetes.io/service-name=kitchen      # the Service's live list of cooks
```

🧠 **Remember:** *Pod IPs change every time a Pod is replaced. A Service gives one name and one IP that never change, and sends each connection to a healthy Pod.*

🔎 Go deeper: [Module 04](../04-why-pod-ips-break/README.md) (watch Pod IPs break things), [Module 05](../05-services/README.md) (every Service type, 1 vs 3 replicas)

---

## Stop 5 — Names are a phone book 📒

🎬 **Watch:** [A DNS lookup, step by step](https://network.learnk8s.in/animations/#dns)

👀 **See it live:** the shop says `http://kitchen`; something has to turn that name into an IP. That's CoreDNS, the cluster's phone book.

⌨️ **Do it:**

```bash
kubectl exec pod-a -- nslookup kitchen                     # name → the Service's IP
kubectl exec pod-a -- cat /etc/resolv.conf                 # where every Pod sends its questions
hubble observe --from-pod default/pod-a --port 53 --last 4 # the questions, on the wire
```

🧠 **Remember:** *Every Pod asks CoreDNS (at a Service IP, `10.96.0.10`) to turn names into IPs. "Works by IP but not by name" is always DNS.*

🔎 Go deeper: [Module 06](../06-dns-coredns/README.md) (search domains, the `ndots:5` trap, StatefulSets)

---

## Stop 6 — Locked doors 🚪

🎬 **Watch:** [How a NetworkPolicy drops a packet](https://network.learnk8s.in/animations/#policy)

⌨️ **Do it:** lock every door in the namespace, and watch the shop break:

```bash
kubectl apply -f 09-network-policy/manifests/01-default-deny.yaml
sleep 8
kubectl logs deploy/pizza-shop --tail=4             # ❌ kitchen unreachable
hubble observe --verdict DROPPED --last 3           # who was stopped, and why
```

👀 **See it live:** the story turns red, `📦 pizza-shop-… ─▶ 🍽️ kitchen-… :80   🚫 BLOCKED by a network policy`, in the **📡 Radar** tab the blocked paths turn into dashed lines, and in the **🛰️ Hubble UI** tab the **Verdict** column says **dropped**:

![Hubble UI: the same calls, now dropped by a policy](../docs/images/live/hubble-ui-policy-drops.png)

Unlock it again:

```bash
kubectl delete -f 09-network-policy/manifests/01-default-deny.yaml
sleep 5
kubectl logs deploy/pizza-shop --tail=2             # ✅ back
```

🧠 **Remember:** *By default every Pod can reach every Pod. A NetworkPolicy turns that into "only who I allow", and Cilium enforces it in the kernel, before the packet ever arrives.*

🔎 Go deeper: [Module 08](../08-observability-hubble/README.md) (Hubble, Grafana), [Module 09](../09-network-policy/README.md) (allow by label, by HTTP path, by DNS name)

---

## Stop 7 — The front door, and the bodyguards 🏬

🎬 **Watch:** [NodePort: from your laptop to a Pod](https://network.learnk8s.in/animations/#nodeport) and [The Envoy L7 proxy](https://network.learnk8s.in/animations/#envoy)

So far everything happened **inside** the cluster. Customers come from **outside**:

⌨️ **Do it:** give the kitchen a real external IP (a `LoadBalancer` Service) and call it like a customer:

```bash
kubectl apply -f 05-services/manifests/kitchen-loadbalancer.yaml
kubectl wait --for=jsonpath='{.status.loadBalancer.ingress[0].ip}' svc/kitchen-lb --timeout=60s
LB_IP=$(kubectl get svc kitchen-lb -o jsonpath='{.status.loadBalancer.ingress[0].ip}')
docker run --rm --network kind nicolaka/netshoot curl -s http://$LB_IP | grep Hostname   # an outside "customer"
kubectl delete -f 05-services/manifests/kitchen-loadbalancer.yaml
```

The two layers on top, in one sentence each:

| Layer | What it adds | Module |
|---|---|---|
| **Ingress / API gateway** (Emissary) | **One** front door for many apps: routes by host and path, does TLS, canary releases, retries, timeouts | [10](../10-ingress-emissary/README.md) |
| **Service mesh** (Linkerd) | A bodyguard next to **every** Pod: encrypts all traffic (mTLS), retries, per-request load balancing, who-may-call-whom by identity | [11](../11-service-mesh-linkerd/README.md) |

🧠 **Remember:** *Outside traffic comes in through a LoadBalancer or an Ingress; inside, a mesh can secure and steer every call. Underneath, it's always the same Pods, cables and Services you just saw.*

---

## 🧠 The 7 sentences to keep forever

1. A node is a machine on a network; in kind it's a container on a virtual switch.
2. A Pod is a private network (namespace) with one IP and one cable (veth) to its node.
3. Every request is a handful of packets, and you can always read them.
4. Pod IPs change; a Service is the name and IP that don't.
5. CoreDNS turns names into IPs; "works by IP, not by name" means DNS.
6. Everything can talk to everything, until a NetworkPolicy says otherwise.
7. Outside traffic enters through a LoadBalancer or Ingress; a mesh secures the calls inside.

Print it. Every problem you'll ever debug lives in one of these seven sentences.

---

## Where to go next

You've now seen every layer once. The modules zoom in, in the same order:

| You saw… | Zoom in with |
|---|---|
| Stop 1: machines and switches | [00 Build your lab](../00-setup/README.md) (by hand this time), [01 Linux networking by hand](../01-linux-networking/README.md) |
| Stop 2: Pods and cables | [02 Pod networking](../02-pod-networking/README.md) |
| Stop 3: packets across nodes | [03 Pod to Pod](../03-pod-to-pod/README.md), [07 eBPF](../07-ebpf-mastery/README.md) |
| Stop 4: Services | [04 Why Pod IPs break](../04-why-pod-ips-break/README.md), [05 Services](../05-services/README.md) |
| Stop 5: DNS | [06 DNS](../06-dns-coredns/README.md) |
| Stop 6: locked doors | [08 Observability](../08-observability-hubble/README.md), [09 Network policy](../09-network-policy/README.md) |
| Stop 7: front door and mesh | [10 Ingress](../10-ingress-emissary/README.md), [11 Service mesh](../11-service-mesh-linkerd/README.md) |
| When it breaks | [12 3 AM troubleshooting](../12-troubleshooting-3am/README.md) |

Keep the console open while you work through them: every module has a **🎙️ Watch it live** box telling you what to look for.

When you're done for the day:

```bash
./scripts/visual-lab.sh down
```
