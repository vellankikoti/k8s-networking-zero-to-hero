# 🎬 Kubernetes networking, animated

An interactive packet walker for this course. Pick a journey, press **Play** (or step with ← →), and watch:

- the **packet move** through Pods, veth cables, eBPF, tunnels and nodes,
- its **headers change** at every hop (changed fields light up),
- a **plain-English explanation** of what just happened and why,
- a **command to prove it** in your own lab cluster, plus a link to the module that goes deeper.

| Journey | What you watch | Module |
|---|---|---|
| [Where a Pod IP comes from](https://vellankikoti.github.io/k8s-networking-zero-to-hero/animations/#pod-ip) | podCIDR slice → scheduler → kubelet → CNI ADD → Cilium IPAM → veth | 00, 02 |
| [Pod to Pod on one node](https://vellankikoti.github.io/k8s-networking-zero-to-hero/animations/#same-node) | veth → eBPF → `bpf_redirect`, no iptables | 03 |
| [Pod to Pod across nodes](https://vellankikoti.github.io/k8s-networking-zero-to-hero/animations/#cross-node) | VXLAN wrap, the underlay, unwrap, identity in the VNI | 03 |
| [How a Service IP works](https://vellankikoti.github.io/k8s-networking-zero-to-hero/animations/#service) | socket LB at `connect()`: the ClusterIP never hits the wire | 05 |
| [A DNS lookup, step by step](https://vellankikoti.github.io/k8s-networking-zero-to-hero/animations/#dns) | `resolv.conf`, ndots:5, kube-dns Service, CoreDNS | 06 |
| [How a NetworkPolicy drops a packet](https://vellankikoti.github.io/k8s-networking-zero-to-hero/animations/#policy) | labels → identities → policy map → DROP | 09 |
| [From your laptop to a Pod (NodePort)](https://vellankikoti.github.io/k8s-networking-zero-to-hero/animations/#nodeport) | Docker port mapping, DNAT + SNAT, the lost client IP | 05 |
| [Why some Pods have the node's IP](https://vellankikoti.github.io/k8s-networking-zero-to-hero/animations/#host-network) | hostNetwork, one IP many ports, port clashes | 00, 02 |
| [HTTP rules through Envoy](https://vellankikoti.github.io/k8s-networking-zero-to-hero/animations/#envoy) | eBPF → cilium-envoy, 403 vs silent drop | 14 |
| [Why port-forward fails in browser labs](https://vellankikoti.github.io/k8s-networking-zero-to-hero/animations/#port-forward) | 127.0.0.1 vs 0.0.0.0, API server → kubelet stream | 00 |
| [Calico: plain routing with BGP](https://vellankikoti.github.io/k8s-networking-zero-to-hero/animations/#calico-bgp) | BGP routes, 169.254.1.1 proxy ARP, no tunnel | 13 |

## How to open it

- **Online:** <https://vellankikoti.github.io/k8s-networking-zero-to-hero/animations/> (served by GitHub Pages from the `docs/` folder).
- **Offline, from your clone:** open `docs/animations/index.html` in any browser. No build step, no server, no internet needed (fonts fall back to your system font).

Each journey has its own link (`#cross-node`, `#dns`, ...), so modules link straight to the right one.

## How it's built

Two files, no framework:

- `index.html`: the player (SVG stage, controls, header panel).
- `scenes.js`: every journey as data. A scene is a list of boxes, wires and steps; a step says where the packet travels (`go`), what headers it carries (`pkt`), what to highlight (`hl`), the narration (`d`) and an optional lab command (`cmd`). The format is documented at the top of the file.

To add a journey, copy a scene in `scenes.js`, change the boxes and steps, and open `index.html` to check it. Keep the addresses consistent with the course cluster from Module 00, and make every step answer “what changed, and why?”.
