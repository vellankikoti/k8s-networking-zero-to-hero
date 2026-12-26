# Seeing the network: which open-source tools, and why

The course wants learners to **see** Kubernetes networking: the wiring, the traffic, the packets, and how a request travels. This page records which open-source tools we evaluated for that, what each one shows, and what the course uses. Last reviewed: December 2026.

## What the course uses

| Tool | Shows | License | Where in the course |
|---|---|---|---|
| **Network Explorer** (this repo, `docs/explorer/`) | A request's journey hop by hop, on a map with the official Kubernetes icons, with real captured output at every step | Apache-2.0 (course), icons Apache-2.0 / CC-BY-4.0 | <https://network.learnk8s.in/explorer/>, linked from the modules |
| **Live network console** (this repo, `visual-lab/`) | Every live connection as one plain-English line, with Hubble UI and Edgeshark in tabs | Apache-2.0 | `./scripts/visual-lab.sh up` → <http://localhost:8080> |
| **Hubble UI** (Cilium) | Live service map and flow table, allowed/dropped, HTTP/DNS details | Apache-2.0 | Module 08, the console's traffic tab |
| **Edgeshark** (Siemens) | Every container's and Pod's network namespace, veth cable and bridge, drawn live | MIT | The console's wiring tab, Module 01 |
| **termshark** (in `nicolaka/netshoot`) | Packets, decoded layer by layer, inside any Pod | MIT | The big picture tour, stop 3 |

## What we evaluated and didn't adopt (yet)

| Tool | What it is | Why not (yet) |
|---|---|---|
| **Radar** (Skyhook) | A Kubernetes UI with a live topology (ownership, Service → Pod routing, ingress paths) and a live traffic map that can read **Hubble**, which the course cluster already has | The most promising candidate. Apache-2.0, a single binary using your kubeconfig. Not yet tested on the course cluster. |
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
