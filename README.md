# Kubernetes Networking: Zero to Hero 🚀

### A hands-on master class: from `eth0` to eBPF, Services, Hubble, Emissary and Linkerd

> **Who is this for?** Anyone who wants to *really* understand Kubernetes networking, starting from **zero networking knowledge**. Every concept is explained in simple English with real-life examples (mostly pizza 🍕), and **every single concept is something you run, break and fix yourself** on a real multi-node cluster on your laptop.

> 📘 **Read it as a website:** [**network.learnk8s.in**](https://network.learnk8s.in) — same content, with a sidebar for every module, search, dark mode and the animations built in. Part of [learnk8s.in](https://learnk8s.in).

[![Every module tested end to end](https://github.com/vellankikoti/k8s-networking-zero-to-hero/actions/workflows/modules-e2e.yml/badge.svg)](https://github.com/vellankikoti/k8s-networking-zero-to-hero/actions/workflows/modules-e2e.yml) Every command in every module is run automatically, in order, on a fresh Ubuntu machine every week.

![The big picture](docs/images/big-picture.svg)

---

## Why this course?

Most people can `kubectl apply` a Deployment. Very few can answer:

- What *is* a Pod's `eth0`, and where does the other end of the cable go?
- How does a packet get from a Pod on node 1 to a Pod on node 2?
- Why does my app break when a Pod restarts, and how does a **Service** fix it?
- Where does a Service IP live? (Spoiler: nowhere. You'll prove it.)
- What happens to traffic during a Pod failure with **1 replica vs 3 replicas**?
- How does **eBPF** let you see, count, change and drop packets **inside the kernel**?
- How do I see **every request** in my cluster, and **why** one was dropped?
- What does an **ingress / API gateway** add? What does a **service mesh** add?
- It's 3 AM and checkout is down. **Where do I start?**
- Why do `calico-node` and `kube-apiserver` have the **node's IP**, but CoreDNS doesn't?
- How do **Calico** and **Cilium** really differ, down to the routing table and the eBPF map?
- Can you **write your own eBPF tool** that tells you *why* the kernel dropped a packet?

By the end, you'll answer all of these **from experience**, not from memory.

---

## 🗺️ The course map

![Course map](docs/images/course-map.svg)

| # | Module | You will... | Time |
|---|---|---|---|
| ★ | [**The big picture**](./big-picture/README.md) | **Start here.** See the whole network once, live, in 7 stops: the machines, the cables, the packets, Services, DNS, policy and the front door, each one live in the network console. Then every module is zooming into something you've already seen | 45 min |
| 🧭 | [**Network Explorer**](https://network.learnk8s.in/explorer/) | Watch requests travel through the cluster, hop by hop, on a map drawn with the official Kubernetes icons. 13 lessons: **one request end to end** (DNS, Service IP, veth, eBPF, VXLAN), **NodePort** (from your laptop in), **NetworkPolicy** (locked doors, L7 403s), **Ingress** (one front door), **how a Pod gets its network** (CNI, in 0.6 s), **DNS ndots** (one name, eight questions), **why Pod IPs break**, **the service mesh** (0 secrets on the wire), **Linux by hand**, **eBPF inside the kernel**, **Calico**, **the Cilium agent** (killed mid-ping, 0 loss) and **your own eBPF tools in Python**. Every step shows real output captured on the course cluster, with Radar's live map of the same scene | 90 min |
| 00 | [**Build your lab**](./00-setup/README.md) | Create a 3-node **kind** cluster with **no CNI and no kube-proxy**, see why nodes are `NotReady`, install **Cilium** step by step | 30 min |
| 01 | [**Linux networking by hand**](./01-linux-networking/README.md) | Build "Pod networking" yourself with namespaces, **veth** cables, a **bridge**, a gateway and **NAT** | 45 min |
| 02 | [**Pod networking**](./02-pod-networking/README.md) | Create Pods, check their IPs, follow the cable from `eth0` to the node, meet the **pause** container, see what the **CNI** does | 45 min |
| 03 | [**Pod to Pod**](./03-pod-to-pod/README.md) | Trace traffic on the same node and across nodes, capture the **VXLAN** envelope, discover **MTU** | 45 min |
| 04 | [**Why Pod IPs break**](./04-why-pod-ips-break/README.md) | Hard-code a Pod IP and **watch it fail**: Pod deleted, Pod restarted, scaled, IP reused, node lost | 30 min |
| 05 | [**Services**](./05-services/README.md) | Fix it all with a **Service**: EndpointSlices, eBPF load balancing, **1 vs 3 replicas**, readiness, **ClusterIP, NodePort, LoadBalancer, ExternalName, Headless** | 60 min |
| 06 | [**DNS**](./06-dns-coredns/README.md) | CoreDNS, `resolv.conf`, the **ndots:5** trap, headless Services, **StatefulSet** names | 40 min |
| 07 | [**eBPF mastery**](./07-ebpf-mastery/README.md) | How eBPF works, explore Cilium's programs and maps, **write and attach your own XDP program**, meet the **verifier**, **bpftrace**, **Tetragon** | 75 min |
| 08 | [**Observability**](./08-observability-hubble/README.md) | **Hubble** CLI and UI, **L7 HTTP/DNS visibility**, Prometheus + **Grafana** dashboards | 45 min |
| 09 | [**Network policy**](./09-network-policy/README.md) | Zero trust: default deny, allow by label, **L7 HTTP rules**, **egress by DNS name** | 45 min |
| 10 | [**Ingress with Emissary**](./10-ingress-emissary/README.md) | 14 scenarios: path/host/header routing, **canary**, rewrites, **timeouts, retries, circuit breakers**, CORS, sticky sessions, **TLS** | 75 min |
| 11 | [**Service mesh with Linkerd**](./11-service-mesh-linkerd/README.md) | **Sniff plaintext, then mTLS**, golden metrics, traffic splits, retries, **authorization**, rate limits, failure accrual | 75 min |
| 12 | [**3 AM troubleshooting**](./12-troubleshooting-3am/README.md) | A step-by-step debugging method and **3 broken production incidents** to fix yourself | 45 min |
| | **🏆 Mastery track** | | |
| 13 | [**Calico deep dive**](./13-calico-deep-dive/README.md) | A second cluster on **Calico**: who gets which IP and why, `/26` IPAM blocks, the `169.254.1.1` fake gateway, **BGP** routes, routed vs **VXLAN** on the wire, kube-proxy's iptables, Felix policy | 90 min |
| 14 | [**Cilium deep dive**](./14-cilium-deep-dive/README.md) | Identities → eBPF policy maps, conntrack/NAT, **kill the agent with zero packet loss**, switch **tunnel → native routing** live, **WireGuard** on the wire, the socket LB | 90 min |
| 15 | [**eBPF with Python**](./15-ebpf-python/README.md) | Write your own tools: connection snitch, handshake stopwatch, retransmit radar, **drop detective with kernel drop reasons**, and a live **network X-ray** | 75 min |

### 🎬 Watch it happen: animated packet journeys

Before (or after) a module, watch the packet do it: **[Kubernetes networking, animated](https://network.learnk8s.in/animations/)**. Eleven step-by-step journeys (Pod IPs, same-node and cross-node traffic, VXLAN, Services, DNS, NetworkPolicy, NodePort, hostNetwork, Envoy, port-forward, Calico BGP) show every hop, every header change and the command that proves it in your lab. Offline? Open [`docs/animations/index.html`](docs/animations/) from your clone. [More about it](docs/animations/README.md).

**Do the modules in order.** Each one builds on the apps and ideas of the previous ones. Modules 13–15 assume you finished 00–12.

---

## 🧰 What you need

| | Minimum | Recommended |
|---|---|---|
| CPU / RAM | 4 cores / 8 GB | 8 cores / 16 GB (Modules 10–11 run many Pods) |
| Disk | 20 GB free | 30 GB |
| OS | Linux, macOS, or Windows with WSL2 | Linux or macOS |
| Docker | Docker Engine or Docker Desktop | Docker Desktop: give it 8 GB+ RAM |

Tools: `docker`, `kind`, `kubectl`, `helm`, `cilium` CLI, `hubble` CLI (and `linkerd` CLI in Module 11). [Module 00, Step 1](./00-setup/README.md) installs them **one at a time**, explaining what each one is for and letting you try it. [`scripts/install-prereqs.sh`](./scripts/install-prereqs.sh) does the same in one go, for when you already know them.

### Tested versions

| Component | Version |
|---|---|
| kind / Kubernetes | v0.33.0 / v1.37 |
| Cilium (CNI, kube-proxy replacement, Hubble) | 1.20.3 |
| Emissary-ingress | 4.2.0 |
| Linkerd | edge-26.12.1 (+ Gateway API v1.6.1) |
| Tetragon | 1.8.0 |
| Calico (Module 13) | v3.33.1 (Tigera operator) |
| bpftrace (Module 15) | 0.20 (Ubuntu 24.04) |

---

## ⚡ Quick start

```bash
git clone https://github.com/vellankikoti/k8s-networking-zero-to-hero.git
cd k8s-networking-zero-to-hero

./scripts/install-prereqs.sh     # shortcut for Module 00 Step 1 (installs the CLIs)
./scripts/setup-cluster.sh       # kind cluster + Cilium + Hubble + LoadBalancer IP pool

kubectl get nodes
cilium status
```

Then take [**the 45-minute big picture tour**](./big-picture/README.md): it opens the live network console and walks you through the whole network.

> 💡 The script is a shortcut. **Module 00 walks you through the same steps by hand** and explains every flag. Do it right after the tour.

When you're done (or want to start over):

```bash
./scripts/cleanup-all.sh
```

---

## 🎙️ The live network console: watch it, don't just read about it

```bash
./scripts/visual-lab.sh up      # then open http://localhost:8080 (ADDRESS=0.0.0.0 in a browser lab)
```

Keep it open next to your terminal. Every command you run shows up as **one plain-English line per connection**: who called whom, on the same node or through the tunnel, the HTTP answer, the DNS question, or 🚫 blocked and why. Background chatter is folded so your own commands stand out.

![The live network console: the story next to Radar's live traffic map](docs/images/live/console-with-radar.png)

| Part | Shows | Built on (all open source) |
|---|---|---|
| 🎙️ The story | each connection as a sentence | [Cilium Hubble](https://github.com/cilium/hubble) + [`visual-lab/narrator.py`](visual-lab/narrator.py) |
| 📡 Radar tab | the live traffic map (HTTP latency, DNS, drops) and the topology of every Service, Deployment and Pod | [Radar](https://github.com/skyhook-io/radar) |
| 🛰️ Hubble UI tab | Hubble's own service map, red when dropped | Hubble UI |
| 🦈 Wiring tab | every node, Pod and virtual cable | [Edgeshark](https://github.com/siemens/edgeshark) |
| 🔬 termshark (terminal) | the packets, byte by byte, inside any Pod | [termshark](https://github.com/gcla/termshark) in `nicolaka/netshoot` |

Every module has a **🎙️ Watch it live** box telling you what to look for. Prefer the terminal? `./scripts/watch-traffic.sh` prints the same story. `./scripts/visual-lab.sh down` stops it all.

---

## 📖 How to use this course

- **Type the commands yourself.** Copy-paste is fine, but read each command first. Every command block is meant to be run from the **repository root**.
- **Compare with the expected output.** Your IPs, Pod names and random suffixes will differ. Shapes and numbers (how many queries, how many failures) should match.
- **Break things on purpose.** Each module has "💥" steps. That's where the learning happens.
- **Watch with Hubble.** From Module 03 on, keep `cilium hubble port-forward &` running and a terminal with `hubble observe --follow`.
- **Do the quizzes** at the end of each module (answers are hidden in a click-to-open section).
- **Stuck?** Each module has a troubleshooting section, and [Module 12](./12-troubleshooting-3am/README.md) has a full cheat sheet.

### Legend

| Icon | Meaning |
|---|---|
| 🍕 | The real-life story behind a concept |
| 💥 | Break something on purpose |
| ⚠️ | Gotcha that bites people in production |
| 💡 | Tip |
| 🧠 | Deeper explanation / quiz |

---

## 🏗️ The lab cluster

![kind cluster](docs/images/kind-cluster.svg)

| Thing | Value |
|---|---|
| Cluster name | `k8s-networking` |
| Nodes | 1 control-plane + 2 workers (each node is a Docker container) |
| Pod network | `10.244.0.0/16` (each node gets a `/24`) |
| Service network | `10.96.0.0/16` |
| CNI | Cilium, VXLAN tunnel, **no kube-proxy** (eBPF does Services) |
| Ports on your laptop | `31100` (Module 05 NodePort), `31211` / `31443` (Module 10 ingress HTTP/HTTPS) |
| External IPs | Cilium LB IPAM pool on the Docker `kind` network (`x.y.255.200–250`) |

---

## 📁 Repository layout

```text
.
├── 00-setup/                  kind config + step-by-step cluster/Cilium install
├── 01-linux-networking/       namespaces, veth, bridge, NAT by hand
├── 02-pod-networking/         Pods, eth0, IPs, the pause container, CNI
├── 03-pod-to-pod/             same-node and cross-node (VXLAN) traffic
├── 04-why-pod-ips-break/      the kitchen + pizza-shop apps, failure scenarios
├── 05-services/               all Service types, readiness, LB IPAM
├── 06-dns-coredns/            CoreDNS, ndots, headless, StatefulSets
├── 07-ebpf-mastery/labs/      XDP program, verifier demo, bpftrace, Tetragon
├── 08-observability-hubble/   Hubble, L7 visibility, Prometheus/Grafana
├── 09-network-policy/         default deny, L7 and FQDN policies
├── 10-ingress-emissary/       14 Emissary scenarios + Helm values
├── 11-service-mesh-linkerd/   mTLS, splits, retries, authz, rate limit
├── 12-troubleshooting-3am/    3 broken incidents + solutions
├── 13-calico-deep-dive/       second kind cluster on Calico: BGP, IPAM, VXLAN pool, Felix
├── 14-cilium-deep-dive/       identities, policy maps, native routing, WireGuard, socket LB
├── 15-ebpf-python/labs/       Python + bpftrace tools: snitch, stopwatch, radar, drops, X-ray
├── docs/animations/           interactive packet-journey animations (open index.html)
├── docs/images/               all architecture diagrams (SVG)
├── docs/diagrams/             the diagram generator and its layout checker
├── scripts/                   install, setup, cleanup
├── mkdocs.yml                 the website (network.learnk8s.in): navigation and theme
└── website/                   website build hook, styles, CNAME
```

The diagrams are generated from code: `python3 docs/diagrams/build.py` rebuilds them, and `node docs/diagrams/check.js` (needs Playwright) checks that no text overlaps or leaves its box.

---

## 🌐 The website

[network.learnk8s.in](https://network.learnk8s.in) is built from these same README files with [MkDocs Material](https://squidfunk.github.io/mkdocs-material/), and republished automatically on every push to `main` (`.github/workflows/website.yml`). Edit a module's `README.md` and the website follows.

Preview it on your laptop:

```bash
pip install -r website/requirements.txt
mkdocs serve      # then open http://127.0.0.1:8000
```

## 🤝 Contributing

Changed Module 00 or a script in `scripts/`? Run `./scripts/test-module-00.sh` on a throwaway Linux VM: it pastes every command block of Module 00 into a fresh shell, in order, then tries the speed run. The same test runs on GitHub every week and on every pull request that touches setup ([![Module 00 tested end to end](https://github.com/vellankikoti/k8s-networking-zero-to-hero/actions/workflows/module-00-e2e.yml/badge.svg)](https://github.com/vellankikoti/k8s-networking-zero-to-hero/actions/workflows/module-00-e2e.yml)).

Changed any other module? Build the lab (`./scripts/setup-cluster.sh`), then run that module's commands the way a learner would, each block in a fresh shell:

```bash
./scripts/test-modules.sh 05            # one module (it expects the earlier modules' apps, so run them in order)
KEEP_GOING=1 ./scripts/test-modules.sh all   # every module; list all failures instead of stopping at the first
```

Rules that keep the course working for everyone:

- **Every command block must work on its own**, pasted into a new terminal. If a block uses `$POD_B` or a shortcut like `$CW`, it sets it in its first lines. `python3 scripts/selfcontain-blocks.py <module>/README.md` adds missing definitions for you (`--check` only reports).
- **Never hard-code** an IP, a Pod name or an interface name in a command: look it up (`kubectl get pod pod-b -o jsonpath='{.status.podIP}'`).
- For blocks that can't run unattended, add an HTML comment right above the ```` ```bash ```` line (invisible on GitHub and on the website): `<!-- test: timeout 20 -->` (follows output until Ctrl-C), `<!-- test: fails -->` (demonstrates an error on purpose), `<!-- test: skip <why> -->`, `<!-- test: cwd <dir> -->`, `<!-- test: container <name> -->`, `<!-- test: instead <command> -->`. The details are at the top of `scripts/test-modules.sh`.

The same test runs on GitHub for every pull request that touches a module, and every Monday.

Found a typo, an outdated version, or an output that looks different on your machine? Open an issue or a pull request. Improvements to explanations and new "💥 break it" scenarios are very welcome.

Happy packet hunting! 🕵️‍♀️📦
