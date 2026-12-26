# 🎙️ The live network console

**What it is:** one web page, <http://localhost:8080>, that shows the traffic in your kind cluster **live, as plain-English sentences**, one line per connection. Keep it open next to your terminal: every command you run shows up there a second later.

```text
📦 pod-a ─▶ 🍽️ kitchen-6rtfp :80 (a Pod of Service 'kitchen')   🚇 across nodes (worker → worker2)  🔌 connecting
📦 pod-a ⇄ 🍽️ kitchen-6rtfp   💬 GET http://kitchen/ → ✅ 200 in 1 ms
📦 pod-a ─▶ 📦 pod-b :80   🚫 BLOCKED by a network policy
```

## Try it in 3 commands

You need the course cluster (Module 00, or `./scripts/setup-cluster.sh`). From the course folder:

```bash
./scripts/visual-lab.sh up                                          # 1. start it
kubectl apply -f 02-pod-networking/manifests/pods.yaml              # 2. some Pods to play with
kubectl wait --for=condition=Ready pod/pod-a pod/pod-b pod/pod-c --timeout=120s
```

3. Open **<http://localhost:8080>**, then run anything that makes traffic and watch the page:

```bash
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
kubectl exec pod-a -- curl -s -o /dev/null $POD_B          # → one line: pod-a ─▶ pod-b, 🏠 same node
kubectl exec pod-a -- nslookup kubernetes.default          # → a line: pod-a asks CoreDNS
```

Stop it with `./scripts/visual-lab.sh down`.

## What's on the page

| Part | What you see | Comes from |
|---|---|---|
| 🎙️ **Story** (main view) | One sentence per connection: who called whom, which Service, same node or through the VXLAN tunnel, the HTTP answer, DNS questions, and 🚫 drops with the reason | Cilium's **Hubble** (already in your cluster), translated by `narrator.py` |
| **— mark —** button | Draws a line, so you can tell what your *next* command caused | |
| **Filter** box | Show only lines with a word, e.g. `BLOCKED` or `kitchen` | |
| 📡 **Radar** tab | The live traffic map: who calls whom, HTTP counts and latency, DNS, dropped connections as dashed lines, and a flow table | **Radar** (a container, reads Hubble) |
| 🗺️ **Topology** tab | Every Service → Deployment → Pod chain, policies and Cilium endpoints | **Radar** |
| 🛰️ **Hubble UI** tab | Hubble's own service map and flow table | Hubble UI (in your cluster) |
| 🦈 **Wiring** tab | Every node, Pod and virtual cable, drawn | **Edgeshark** (two Docker containers) |

An app calling another app every second (like the course's pizza-shop) would flood the page, so repeats fold into one `🔁 … ×10 more in the last 10 s` line every 10 seconds. Your own commands always print in full.

## What the files are

| File | What it does |
|---|---|
| [`scripts/visual-lab.sh`](../scripts/visual-lab.sh) | `up` starts everything below; `down` stops it; `status` says what's running |
| [`visual-lab/narrator.py`](narrator.py) | Reads Hubble's live stream (`hubble observe --follow`), where one web request is 10–20 raw events, and writes one sentence per connection. With `--web 8080` it serves the page |
| [`visual-lab/console.html`](console.html) | The page itself: the story feed plus the two tabs |
| Radar | `up` runs `ghcr.io/skyhook-io/radar:1.25.0` on kind's network, on port 9280, with a private copy of the kubeconfig ([details](TOOLS.md#how-radar-runs-in-the-lab-and-what-we-checked)) |
| [`visual-lab/edgeshark.yaml`](edgeshark.yaml) | Docker Compose file for Edgeshark (copied from [siemens/edgeshark](https://github.com/siemens/edgeshark)) |
| [`scripts/watch-traffic.sh`](../scripts/watch-traffic.sh) | The same story in a terminal instead of a browser. Takes Hubble filters: `./scripts/watch-traffic.sh --pod pod-a` |

What `up` starts, all on your machine:

```text
 your browser ── http://localhost:8080 ──▶ narrator.py --web ◀── hubble observe ◀── Hubble Relay (port-forward :4245)
              ── http://localhost:9280 ──▶ Radar (container on kind's network) ─▶ API server + Hubble Relay
              ── http://localhost:12000 ─▶ Hubble UI (port-forward)
              ── http://localhost:5001 ──▶ Edgeshark (Docker containers, they see every container's network)
```

## When something looks wrong

| You see | Why | Fix |
|---|---|---|
| Page says "Waiting for traffic" | Nothing has made a connection yet | Run a `curl` from a Pod |
| Page says "reconnecting…" | `narrator.py` stopped | `./scripts/visual-lab.sh up` again |
| No lines at all, ever | Hubble isn't reachable | `cilium hubble port-forward &` then `hubble status` |
| Traffic map tab is blank | Hubble UI port-forward stopped | `./scripts/visual-lab.sh up` again |
| Wiring tab is empty | Edgeshark hasn't looked yet | Click its refresh button |
| Only system traffic interests you | Hidden by default | `./scripts/watch-traffic.sh --all` |
| `visual-lab.sh up` logs | | `/tmp/k8s-networking-visual-lab.log` |

All open source: Cilium Hubble (Apache 2.0), Edgeshark by Siemens (MIT), termshark (MIT). Why these tools, and what else we evaluated: [TOOLS.md](TOOLS.md).
