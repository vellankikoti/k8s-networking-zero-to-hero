# 🧭 Network Explorer

An interactive, step-by-step map of the cluster's network: one request at a time, hop by hop, drawn with the official Kubernetes icons. Served at **<https://network.learnk8s.in/explorer/>**.

Every lesson with a cluster also shows the same scene in **Radar** (the visual lab's live traffic map): a real screenshot in the step's **See the real thing**, with what to look at. In Lesson 11 Radar reads Calico's own flows (Goldmane) instead of Hubble. Lesson 9 has no Radar card: it has no cluster, only Linux namespaces in one container, so it shows Edgeshark's wiring view instead.

Each step: the map zooms onto the parts involved and dims the rest, a dot carries the packet along its path, the terminal types the command, and the side panel tells the story, with glossary words (dotted underline), **See the real thing** (output captured on the course cluster) and **Why?** (the deeper reason).

Controls: **▶** plays, **⏮ ⏭** or the arrow keys step, the timeline jumps, **1×** changes speed, **☀** switches day and night. Every step has its own link (`?lesson=request-journey#4`).

## Lessons

| Lesson | Follows |
|---|---|
| 1. [`request-journey`](lessons/request-journey.js) | `curl http://kitchen` from pod-a: DNS, the Service IP, the veth cable, Cilium's checks, the VXLAN tunnel, delivery and the reply |
| 2. [`nodeport`](lessons/nodeport.js) | `curl localhost:31100` from your laptop: kind's port mapping, the NodePort on every node, SNAT, the tunnel stamped "world", and `externalTrafficPolicy: Local` |
| 3. [`network-policy`](lessons/network-policy.js) | Default deny (dropped on the kitchen's node, silent timeout), an allow rule by label, and a Cilium L7 rule where Envoy answers 403 |
| 4. [`ingress`](lessons/ingress.js) | `curl localhost:31211/menu/` through Emissary: NodePort to Envoy, a Mapping, a brand-new connection, what the app sees, and a 404 |
| 5. [`pod-network`](lessons/pod-network.js) | `kubectl run new-pod` to Ready in 0.6 s: scheduler, kubelet, containerd's sandbox (pause), the CNI plugin, Cilium's IPAM, the veth pair, the identity and the eBPF program |
| 6. [`dns-ndots`](lessons/dns-ndots.js) | `api.github.com` from a Pod: the search list and ndots:5 turn one lookup into 8 questions (6 NXDOMAIN); a trailing dot cuts it to 2 |
| 7. [`pod-ips-break`](lessons/pod-ips-break.js) | The shop saved a kitchen Pod's IP; the Pod is replaced with a new IP; Cilium drops every order as "stale or unroutable IP"; the Service name fixes it |
| 8. [`service-mesh`](lessons/service-mesh.js) | Linkerd: the secret read off the wire, one annotation adds a proxy to every Pod, the same sniff finds 0 secrets, SECURED edges and `tap tls=true` |
| 9. [`linux-by-hand`](lessons/linux-by-hand.js) | Plain Linux, no Kubernetes: a namespace, a veth cable, a server only its own namespace can see, a bridge, a gateway and NAT (seen on the wire and in conntrack) |
| 10. [`ebpf`](lessons/ebpf.js) | The eBPF programs on every cable of a node, one program up close (939 bytes of JIT code), the Service, conntrack and policy maps, a drop traced to `bpf_lxc.c:2401`, and a one-line bpftrace program |
| 11. [`calico`](lessons/calico.js) | Calico on its own cluster: /26 blocks, the fake gateway 169.254.1.1, BGP-learned routes, Pod IPs bare on the wire (and a VXLAN pool), a silent node losing its routes, kube-proxy and Felix iptables, Whisker |
| 12. [`cilium-deep`](lessons/cilium-deep.js) | Identities, the agent killed mid-ping (150/150), a secret read inside VXLAN, then WireGuard on and 0 secrets on the wire (captured on a GitHub Actions runner), the socket load balancer |
| 13. [`ebpf-python`](lessons/ebpf-python.js) | Module 15's five Python eBPF tools on the cluster: the Snitch, the Stopwatch (same node vs VXLAN), timeout vs refused, the kernel's drop reasons, and the X-Ray |

## Add a lesson

A lesson is one data file in `lessons/`, plus one `<script>` line in `index.html`. See the comment at the top of [`explorer.js`](explorer.js) for every field. In short:

- `frames`: the boxes behind everything (the cluster, each node).
- `things`: the cast. An `icon` (`pod`, `svc`, `netpol`, `ing`, `node`, `api`, `kubelet`, ... from `icons/`) or a `chip` (an interface or program, like `lxc…` or `cilium_vxlan`). `virtual: true` draws a dashed box: a rule, not a place.
- `edges`: the cables between them (`dash: true` for virtual ones).
- `steps`: for each step, `focus` (the area to zoom to), `hl` (what to highlight), `path` (where the dot travels), `tag` (the label on the dot), `cmd`/`out` (the terminal), and the story: `title`, `lead`, `body`, `real`, `why`, `remember`, `go`.

**Rule for `real`:** only output that was really captured on the course cluster, from one run, so all the numbers on the map agree with each other. A card from a different run (like most Radar screenshots, in `radar/`) says so in its title. A card can show a screenshot with `img: "radar/<file>.png"` (Radar) or `img: "shots/<file>.png"` (other tools, like Calico Whisker).

## Credits

Icons: the [Kubernetes Icons Set](https://github.com/kubernetes/community/tree/master/icons) from kubernetes/community, licensed Apache-2.0 or CC-BY-4.0. Kubernetes is a registered trademark of The Linux Foundation.
