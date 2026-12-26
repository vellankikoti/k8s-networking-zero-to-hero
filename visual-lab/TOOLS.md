# Seeing the network: which open-source tools, and why

The course wants learners to **see** Kubernetes networking: the wiring, the traffic, the packets, and how a request travels. This page records which open-source tools we evaluated for that, what each one shows, and what the course uses. Last reviewed: December 2026.

## What the course uses

| Tool | Shows | License | Where in the course |
|---|---|---|---|
| **Network Explorer** (this repo, `docs/explorer/`) | A request's journey hop by hop, on a map with the official Kubernetes icons, with real captured output at every step | Apache-2.0 (course), icons Apache-2.0 / CC-BY-4.0 | <https://network.learnk8s.in/explorer/>, linked from the modules |
| **Live network console** (this repo, `visual-lab/`) | Every live connection as one plain-English line, with Radar, Hubble UI and Edgeshark in tabs | Apache-2.0 | `./scripts/visual-lab.sh up` → <http://localhost:8080> |
| **Radar** (Skyhook) 1.25.0 | **Live Traffic**: a map of who calls whom, from Hubble, with HTTP counts and latency, DNS, and dropped connections as dashed lines, plus a live flow table. **Topology**: every Service → Deployment → ReplicaSet → Pod chain, policies and Cilium endpoints, by namespace | Apache-2.0 | The console's Radar and Topology tabs, <http://localhost:9280> |
| **Hubble UI** (Cilium) | Live service map and flow table, allowed/dropped, HTTP/DNS details | Apache-2.0 | Module 08, the console's traffic tab |
| **Edgeshark** (Siemens) | Every container's and Pod's network namespace, veth cable and bridge, drawn live | MIT | The console's wiring tab, Module 01 |
| **termshark** (in `nicolaka/netshoot`) | Packets, decoded layer by layer, inside any Pod | MIT | The big picture tour, stop 3 |

### How Radar runs in the lab, and what we checked

- `./scripts/visual-lab.sh up` runs `ghcr.io/skyhook-io/radar:1.25.0` as a container on kind's Docker network, with kind's internal kubeconfig, so it doesn't depend on reaching `localhost` from inside a container (that's what differs between Linux, macOS and Windows; tested on Linux). The kubeconfig holds admin credentials: the script writes it to `~/.cache/k8s-networking/` readable by you only, runs the container as you, and deletes it on `down`.
- Radar finds Hubble Relay on its own (it opens its own port-forward) and shows live traffic within seconds. No cluster changes, no CRDs.
- Tested on the course cluster: the pizza-shop → kitchen map with HTTP counts and latency, pod-c → pod-b, and Module 09's default deny turning the blocked paths into dashed lines.
- **One thing that looks odd:** with an L7 visibility policy on (Module 08's `http-visibility.yaml`), Radar shows an **"Internet · Inbound traffic"** box calling the kitchen. That's Cilium's own Envoy proxy passing on the requests it inspected, from each node's `cilium_host` address, which Radar can't name. Remove the policy and the box shrinks away as Radar's time window moves past that traffic (we watched it go from 145 to 35 connections in a few minutes).

## What we evaluated and didn't adopt (yet)

| Tool | What it is | Why not (yet) |
|---|---|---|
| **Coroot** | An eBPF-based observability platform with an automatic service map, network latency between services and nodes | Apache-2.0 (Community Edition), very capable, but a full observability stack (it brings its own storage). It's heavy for a laptop kind cluster. |
| **Pixie** (CNCF) | eBPF auto-instrumentation: service map, HTTP/gRPC/DNS/Kafka tracing | Heavy, and normally used with a hosted control plane. |
| **Headlamp** (Kubernetes SIG UI) | The successor to the Kubernetes Dashboard, with a Map view of resource relationships | Shows resources and ownership, not network traffic. |
| **Containerlab** (+ TopoViewer, Graphite) | The container-era network emulator: topology files, a live topology graph, closest in spirit to Packet Tracer | Built for router/switch labs. A possible advanced add-on: it can run kind clusters next to virtual routers (BGP labs). |
| **NetObserv** (Red Hat) | eBPF flow collection with a topology view | On plain Kubernetes the topology view loses detail such as Pods and IPs; the full console plugin needs OpenShift. |
| **Kubeshark** | API traffic viewer for Kubernetes | Not open source (Business Source License 1.1); the free edition is limited. |
| **Weave Scope** | Classic live map of containers and hosts | No longer maintained (Weaveworks shut down in 2024). |
| **Caretta**, **Retina**, **Inspektor Gadget** | eBPF network maps and gadgets | Overlap with Hubble on a Cilium cluster; Caretta needs kernel tracepoints some laptops lack. |

## Sources

- Radar: <https://github.com/skyhook-io/radar>, <https://computingforgeeks.com/radar-kubernetes-ui/>
- Coroot: <https://github.com/coroot/coroot>, <https://coroot.com/ebpf>
- Headlamp Map view: <https://kubernetes.io/blog/2026/01/22/headlamp-in-2025-project-highlights/>
- Containerlab graph and TopoViewer: <https://containerlab.dev/cmd/graph/>, <https://containerlab.dev/manual/vsc-extension>, <https://www.github.com/netreplica/graphite>
- NetObserv on plain Kubernetes: <https://github.com/jpinsonneau/network-observability-operator>
- Weave Scope status and alternatives: <https://betterstack.com/community/comparisons/weave-scope-alternatives/>
- Kubeshark license: <https://docs.kubeshark.com/en/license>
- Edgeshark: <https://github.com/siemens/edgeshark>
