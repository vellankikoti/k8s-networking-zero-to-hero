// Scenes for the Kubernetes networking animator (docs/animations/index.html).
//
// Each scene is a little stage play:
//   boxes : [id, x, y, w, h, kind, label, sublabel]   (viewBox is 1000 x 630)
//           kinds: node, host, pod, ebpf, svc, ingress, mesh, kernel, danger, muted, out
//   wires : [fromAnchor, toAnchor, "dash"?]           anchors are "boxId.t|b|l|r|c"
//   steps : t = title, d = narration (trusted HTML written here),
//           go = anchors the packet travels through (first one = where it starts),
//           pkt = the headers it carries now (null hides the packet),
//           tok = "packet" | "token" | "drop" | "ok",  hl = boxes to highlight,
//           cmd = a command that proves this step in your own lab (optional)
//
// IPs follow the course cluster (Module 00): control-plane 172.18.0.4,
// worker 172.18.0.2, worker2 172.18.0.3, Pod slices 10.244.0/1/2.0/24.
// They are examples: your cluster's numbers will differ.

const REPO = "https://github.com/vellankikoti/k8s-networking-zero-to-hero/blob/main/";

// ---------- reusable headers ----------
const eth = (src, dst) => ({ n: "Ethernet", c: "l2", f: [["src MAC", src], ["dst MAC", dst]] });
const ip = (src, dst) => ({ n: "IP", c: "l3", f: [["src", src], ["dst", dst]] });
const tcp = (sp, dp, flags) => ({ n: "TCP", c: "l4", f: [["src port", sp], ["dst port", dp], ["flags", flags]] });
const udp = (sp, dp) => ({ n: "UDP", c: "l4", f: [["src port", sp], ["dst port", dp]] });
const http = (line) => ({ n: "HTTP", c: "l7", f: [["request", line]] });
const vx = (src, dst, vni) => [
  { n: "Outer IP", c: "outer", f: [["src", src], ["dst", dst]] },
  { n: "Outer UDP", c: "outer", f: [["dst port", "8472 (VXLAN)"]] },
  { n: "VXLAN", c: "outer", f: [["VNI", vni]] },
];
const card = (name, rows) => ({ n: name, c: "info", f: rows });

const MAC = { a: "ce:4a:11:0a:01:0a", lxcA: "6e:21:9f:30:aa:01", b: "ce:4a:11:0a:01:14", lxcB: "6e:21:9f:30:bb:02",
  c: "ce:4a:11:0a:02:1e", lxcC: "6e:21:9f:30:cc:03", w: "02:42:ac:12:00:02", w2: "02:42:ac:12:00:03", cp: "02:42:ac:12:00:04" };

// ---------- reusable two-node stage ----------
function twoNodes(leftPods, rightPods, extra = {}) {
  const b = [
    ["W", 20, 30, 470, 528, "node", "worker", "node IP 172.18.0.2 · Pods 10.244.1.0/24"],
    ["W2", 510, 30, 470, 528, "node", "worker2", "node IP 172.18.0.3 · Pods 10.244.2.0/24"],
    ["eW", 150, 470, 210, 48, "host", "eth0", "172.18.0.2"],
    ["eW2", 640, 470, 210, 48, "host", "eth0", "172.18.0.3"],
    ["br", 20, 580, 960, 38, "out", "Docker network “kind” 172.18.0.0/16 (the underlay)", ""],
    ["bpfW", 45, 290, 420, 48, "ebpf", "Cilium eBPF programs", "on every lxc cable and on eth0"],
    ["bpfW2", 535, 290, 420, 48, "ebpf", "Cilium eBPF programs", "on every lxc cable and on eth0"],
    ["vxW", 45, 380, 210, 44, "kernel", "cilium_vxlan", "tunnel device"],
    ["vxW2", 745, 380, 210, 44, "kernel", "cilium_vxlan", "tunnel device"],
  ];
  const w = [["eW.b", "br.t"], ["eW2.b", "br.t"]];
  leftPods.forEach(([id, x, label, sub, lxc]) => {
    b.push([id, x, 82, 190, 78, "pod", label, sub], ["l" + id, x + 15, 205, 160, 40, "host", lxc, "veth (host end)"]);
    w.push([id + ".b", "l" + id + ".t"], ["l" + id + ".b", "bpfW.t"]);
  });
  rightPods.forEach(([id, x, label, sub, lxc]) => {
    b.push([id, x, 82, 190, 78, "pod", label, sub], ["l" + id, x + 15, 205, 160, 40, "host", lxc, "veth (host end)"]);
    w.push([id + ".b", "l" + id + ".t"], ["l" + id + ".b", "bpfW2.t"]);
  });
  return { boxes: b.concat(extra.boxes || []), wires: w.concat(extra.wires || []) };
}

const SCENES = [];

// =====================================================================
// 1. Where a Pod's IP comes from
// =====================================================================
SCENES.push({
  id: "pod-ip", title: "Where a Pod IP comes from", module: ["00-setup", "Module 00 · Step 4b"],
  intro: "Follow a new Pod from “scheduled” to “has an IP”. Three different components each do one small job.",
  boxes: [
    ["CP", 20, 30, 300, 300, "node", "control-plane", "172.18.0.4"],
    ["api", 45, 90, 250, 60, "svc", "kube-apiserver", "the cluster's database front door"],
    ["kcm", 45, 175, 250, 60, "svc", "kube-controller-manager", "gives each node a /24 slice"],
    ["sch", 45, 255, 250, 56, "svc", "kube-scheduler", "picks a node for each Pod"],
    ["W", 350, 30, 630, 588, "node", "worker", "172.18.0.2 · podCIDR 10.244.1.0/24"],
    ["kl", 380, 90, 240, 60, "host", "kubelet", "runs Pods on this node"],
    ["crd", 380, 190, 240, 60, "host", "containerd", "creates the Pod sandbox"],
    ["cni", 380, 290, 240, 60, "ebpf", "cilium-cni binary", "/opt/cni/bin/cilium-cni"],
    ["ag", 380, 400, 240, 70, "ebpf", "cilium agent (IPAM)", "hands out IPs from 10.244.1.0/24"],
    ["conf", 660, 190, 290, 60, "kernel", "/etc/cni/net.d/", "05-cilium.conflist"],
    ["ns", 660, 300, 290, 120, "pod", "pod-a network namespace", "eth0 10.244.1.10/32"],
    ["lxc", 690, 470, 230, 48, "host", "lxc1a2b (host end)", "veth cable into the Pod"],
    ["slice", 380, 520, 240, 70, "muted", "free in 10.244.1.0/24", ".10 .11 .12 … .254"],
  ],
  wires: [["api.r", "kl.l", "dash"], ["kl.b", "crd.t"], ["crd.b", "cni.t"], ["cni.b", "ag.t"], ["crd.r", "conf.l", "dash"],
    ["ns.b", "lxc.t"], ["ag.b", "slice.t", "dash"], ["kcm.t", "api.b"], ["sch.t", "api.b", "dash"]],
  steps: [
    { t: "A node joins and gets its slice", go: ["kcm.c", "api.c"], tok: "token", hl: ["kcm", "W"],
      d: "When <b>worker</b> joined, kube-controller-manager cut one <b>/24</b> out of the cluster's Pod range <code>10.244.0.0/16</code> and wrote it into the node object as <code>spec.podCIDR</code>. Every Pod on this node will get an address from this slice. No CNI is involved yet.",
      pkt: [card("Node object: worker", [["spec.podCIDR", "10.244.1.0/24"], ["status", "NotReady until a CNI exists"]])],
      cmd: "kubectl get nodes -o custom-columns=NODE:.metadata.name,PODCIDR:.spec.podCIDR" },
    { t: "The scheduler picks worker", go: ["sch.c", "api.c"], tok: "token", hl: ["sch"],
      d: "You run <code>kubectl apply</code>. The scheduler chooses <b>worker</b> and writes that choice (<code>spec.nodeName</code>) back to the API server. The Pod still has no IP.",
      pkt: [card("Pod: pod-a", [["spec.nodeName", "worker"], ["status.podIP", "(none yet)"], ["phase", "Pending"]])] },
    { t: "kubelet notices its new Pod", go: ["api.c", "kl.c"], tok: "token", hl: ["kl"],
      d: "kubelet on worker watches the API server for Pods bound to its node. It sees pod-a and asks the container runtime to start it.",
      pkt: [card("Pod: pod-a", [["spec.nodeName", "worker"], ["status.podIP", "(none yet)"], ["phase", "Pending"]])] },
    { t: "containerd creates an empty network namespace", go: ["kl.c", "crd.c", "ns.c"], tok: "token", hl: ["crd", "ns"],
      d: "The Pod gets its own <b>network namespace</b>: a private copy of the network stack. Right now it holds only <code>lo</code>. No cable, no IP, no route.",
      pkt: [card("pod-a netns", [["interfaces", "lo only"], ["IP", "none"], ["routes", "none"]])] },
    { t: "containerd reads the CNI config", go: ["ns.c", "crd.c", "conf.c"], tok: "token", hl: ["conf"],
      d: "Which plugin should wire this namespace? containerd reads the first file in <code>/etc/cni/net.d/</code>. Before Cilium was installed that folder was empty, which is exactly why the node was <b>NotReady</b>.",
      pkt: [card("05-cilium.conflist", [["type", "cilium-cni"], ["meaning", "“call /opt/cni/bin/cilium-cni”"]])],
      cmd: "docker exec k8s-networking-worker ls /etc/cni/net.d/" },
    { t: "CNI ADD: “please wire this namespace”", go: ["conf.c", "crd.c", "cni.c"], tok: "token", hl: ["cni"],
      d: "containerd runs <code>cilium-cni</code> with the command <b>ADD</b>, the Pod's name and the path to its namespace. The binary is tiny; the real work is done by the agent it talks to.",
      pkt: [card("CNI ADD", [["CNI_COMMAND", "ADD"], ["CNI_NETNS", "/var/run/netns/cni-…"], ["CNI_IFNAME", "eth0"]])] },
    { t: "The agent picks a free IP from the slice", go: ["cni.c", "ag.c", "slice.c", "ag.c"], tok: "token", hl: ["ag", "slice"],
      d: "Cilium's IPAM (mode <code>kubernetes</code>) hands out the next free address <b>from this node's slice</b>: <code>10.244.1.10</code>. That's why every Pod's IP tells you which node it lives on.",
      pkt: [card("IPAM", [["pool", "10.244.1.0/24 (worker)"], ["allocated", "10.244.1.10"]])],
      cmd: "kubectl -n kube-system exec ds/cilium -c cilium-agent -- cilium-dbg status | grep IPAM" },
    { t: "A veth cable joins the Pod to the node", go: ["ag.c", "lxc.c", "ns.c"], tok: "token", hl: ["lxc", "ns"],
      d: "The agent creates a <b>veth pair</b>: one end becomes <code>eth0</code> inside the Pod (with 10.244.1.10), the other end <code>lxc…</code> stays on the node. It adds a default route and attaches eBPF programs to the lxc end.",
      pkt: [card("pod-a netns", [["eth0", "10.244.1.10/32"], ["default route", "via 10.244.1.x (cilium_host)"], ["peer", "lxc1a2b on the node"]])],
      cmd: "kubectl exec pod-a -- ip addr show eth0" },
    { t: "Done: kubelet reports the IP", go: ["ns.c", "crd.c", "kl.c", "api.c"], tok: "ok", hl: ["api"],
      d: "CNI ADD returns the IP, kubelet writes it to <code>status.podIP</code>, and <code>kubectl get pods -o wide</code> shows it. <b>hostNetwork Pods</b> (etcd, kube-apiserver, cilium) skip the namespace and CNI steps entirely, so they show the node's IP instead.",
      pkt: [card("Pod: pod-a", [["status.podIP", "10.244.1.10"], ["phase", "Running"]])],
      cmd: "kubectl get pods -A -o wide" },
  ],
});

// =====================================================================
// 2. Pod to Pod on the same node
// =====================================================================
{
  const st = twoNodes(
    [["pA", 45, "pod-a", "10.244.1.10", "lxcA"], ["pB", 275, "pod-b · nginx", "10.244.1.20", "lxcB"]],
    [["pC", 650, "pod-c", "10.244.2.30", "lxcC"]]);
  SCENES.push({
    id: "same-node", title: "Pod to Pod on one node", module: ["03-pod-to-pod", "Module 03"],
    intro: "pod-a runs <code>curl http://10.244.1.20</code>. Both Pods live on worker. Watch the packet skip the node's usual routing completely.",
    ...st,
    steps: [
      { t: "pod-a builds a packet", go: ["pA.c"], hl: ["pA"],
        d: "Inside pod-a's namespace the route table says: send everything to the gateway via <code>eth0</code>. The gateway's MAC was learned with ARP, and Cilium's eBPF answered that ARP with the <b>lxc end's</b> MAC.",
        pkt: [eth(MAC.a, MAC.lxcA), ip("10.244.1.10", "10.244.1.20"), tcp("45678", "80", "SYN")],
        cmd: "kubectl exec pod-a -- ip route" },
      { t: "Through the veth cable", go: ["pA.c", "pA.b", "lpA.c"], hl: ["lpA"],
        d: "A veth pair is a virtual cable: whatever enters <code>eth0</code> in the Pod comes out of <code>lxcA</code> on the node. Nothing in the headers changes.",
        pkt: [eth(MAC.a, MAC.lxcA), ip("10.244.1.10", "10.244.1.20"), tcp("45678", "80", "SYN")] },
      { t: "eBPF on lxcA decides", go: ["lpA.c", "lpA.b", "bpfW.c"], hl: ["bpfW"],
        d: "Cilium's program on lxcA runs for every packet. It looks up <code>10.244.1.20</code> in its endpoint map: a <b>local Pod</b>. It checks egress policy, records a new <b>conntrack</b> entry and prepares to deliver.",
        pkt: [eth(MAC.a, MAC.lxcA), ip("10.244.1.10", "10.244.1.20"), tcp("45678", "80", "SYN"), card("eBPF verdict", [["endpoint", "local: pod-b"], ["policy", "allowed"], ["conntrack", "new"]])],
        cmd: "kubectl -n kube-system exec ds/cilium -c cilium-agent -- cilium-dbg endpoint list" },
      { t: "Redirect straight to pod-b's cable", go: ["bpfW.c", "lpB.b", "lpB.c"], hl: ["lpB"],
        d: "One eBPF call (<code>bpf_redirect</code>) moves the packet to lxcB. It never visits the node's routing table or iptables. Only the MACs are rewritten for the new hop.",
        pkt: [eth(MAC.lxcB, MAC.b), ip("10.244.1.10", "10.244.1.20"), tcp("45678", "80", "SYN")] },
      { t: "nginx receives it", go: ["lpB.c", "lpB.t", "pB.c"], tok: "ok", hl: ["pB"],
        d: "The packet comes out of pod-b's <code>eth0</code>. The IPs never changed: <b>Pod to Pod is plain routing, no NAT</b>. That is a Kubernetes rule every CNI must keep.",
        pkt: [eth(MAC.lxcB, MAC.b), ip("10.244.1.10", "10.244.1.20"), tcp("45678", "80", "SYN")] },
      { t: "The reply takes the same shortcut", go: ["pB.c", "lpB.c", "bpfW.c", "lpA.c", "pA.c"], tok: "ok", hl: ["pA", "pB"],
        d: "nginx answers with SYN-ACK. eBPF finds the conntrack entry, knows it is a reply, and redirects it back to lxcA. Hubble saw both directions.",
        pkt: [eth(MAC.lxcA, MAC.a), ip("10.244.1.20", "10.244.1.10"), tcp("80", "45678", "SYN, ACK")],
        cmd: "hubble observe --from-pod default/pod-a --to-pod default/pod-b --last 5" },
    ],
  });
}

// =====================================================================
// 3. Pod to Pod across nodes (VXLAN)
// =====================================================================
{
  const st = twoNodes([["pA", 45, "pod-a", "10.244.1.10", "lxcA"]], [["pC", 765, "pod-c · nginx", "10.244.2.30", "lxcC"]]);
  const inner = [ip("10.244.1.10", "10.244.2.30"), tcp("45678", "80", "SYN")];
  SCENES.push({
    id: "cross-node", title: "Pod to Pod across nodes", module: ["03-pod-to-pod", "Module 03"],
    intro: "pod-a (worker) calls pod-c (worker2). The Docker network between the nodes has never heard of 10.244.x.x, so Cilium wraps the packet in a tunnel.",
    ...st,
    steps: [
      { t: "pod-a sends to 10.244.2.30", go: ["pA.c", "lpA.c"], hl: ["pA", "lpA"],
        d: "Same start as before: out of pod-a's <code>eth0</code>, out of <code>lxcA</code> on the node.",
        pkt: [eth(MAC.a, MAC.lxcA), ...inner] },
      { t: "eBPF: “that IP lives on another node”", go: ["lpA.c", "bpfW.c"], hl: ["bpfW"],
        d: "The <b>ipcache</b> map says <code>10.244.2.30</code> is pod-c, behind node <code>172.18.0.3</code>. It also knows pod-c's security identity. Egress policy is checked here.",
        pkt: [...inner, card("ipcache lookup", [["10.244.2.30", "identity 5571 (pod-c)"], ["tunnel endpoint", "172.18.0.3"]])],
        cmd: "kubectl -n kube-system exec ds/cilium -c cilium-agent -- cilium-dbg bpf ipcache list | grep 10.244.2" },
      { t: "Wrap it: VXLAN encapsulation", go: ["bpfW.c", "vxW.c"], hl: ["vxW"],
        d: "The original packet goes <b>inside</b> a new one. Outer IPs are the <b>node</b> IPs the underlay understands, outer UDP port is <code>8472</code>, and the VXLAN header carries pod-a's <b>security identity</b> so the other side knows who sent it.",
        pkt: [...vx("172.18.0.2", "172.18.0.3", "17423 = pod-a's identity"), ...inner] },
      { t: "Across the Docker network", go: ["vxW.c", "eW.c", "eW.b", "br.t", "eW2.b", "eW2.c"], hl: ["br", "eW", "eW2"],
        d: "Switches and the Docker bridge only see <code>172.18.0.2 → 172.18.0.3 UDP 8472</code>. The Pod IPs are hidden inside. Run tcpdump on a node's eth0 and you'll see exactly this.",
        pkt: [eth(MAC.w, MAC.w2), ...vx("172.18.0.2", "172.18.0.3", "17423 = pod-a's identity"), ...inner],
        cmd: "docker exec k8s-networking-worker2 tcpdump -ni eth0 -c 4 udp port 8472" },
      { t: "Unwrap on worker2", go: ["eW2.c", "vxW2.c"], hl: ["vxW2"],
        d: "<code>cilium_vxlan</code> on worker2 strips the outer headers. The original packet is back, unchanged, and the sender's identity (17423) came along for free.",
        pkt: [...inner, card("from tunnel", [["source identity", "17423 (pod-a)"]])] },
      { t: "Ingress policy, then deliver", go: ["vxW2.c", "bpfW2.c", "lpC.b", "lpC.c", "pC.c"], tok: "ok", hl: ["bpfW2", "pC"],
        d: "eBPF checks pod-c's ingress policy for identity 17423, then redirects to lxcC. pod-c sees source <code>10.244.1.10</code>: still no NAT. Want no tunnel at all? That's <b>native routing</b> (Module 14) or Calico BGP (next scene but one).",
        pkt: [eth(MAC.lxcC, MAC.c), ...inner] },
    ],
  });
}

// =====================================================================
// 4. Service ClusterIP (socket load balancing)
// =====================================================================
{
  const st = twoNodes([["pA", 45, "pod-a · curl", "10.244.1.10", "lxcA"]], [["pC", 765, "web backend", "10.244.2.30", "lxcC"]], {
    boxes: [["sock", 255, 82, 220, 78, "ebpf", "eBPF at connect()", "socket load balancer"],
      ["svcmap", 255, 205, 220, 64, "svc", "Service “web”", "10.96.120.15:80 → 2 backends"]],
    wires: [["pA.r", "sock.l"], ["sock.b", "svcmap.t", "dash"]],
  });
  SCENES.push({
    id: "service", title: "How a Service IP works", module: ["05-services", "Module 05"],
    intro: "pod-a runs <code>curl http://10.96.120.15</code>, a ClusterIP. No Pod owns that address. So how does the packet get anywhere?",
    ...st,
    steps: [
      { t: "The app calls connect(10.96.120.15:80)", go: ["pA.c"], hl: ["pA"], tok: "token",
        d: "curl asks the kernel for a TCP connection to the Service IP. No packet exists yet; this is only a <b>system call</b>.",
        pkt: [card("connect()", [["destination", "10.96.120.15:80"], ["who owns it", "nobody: it's virtual"]])] },
      { t: "eBPF rewrites the socket, not the packet", go: ["pA.c", "sock.c", "svcmap.c", "sock.c"], hl: ["sock", "svcmap"], tok: "token",
        d: "Cilium hooks <code>connect()</code> itself. It looks up the Service, picks a backend (here <code>10.244.2.30</code>, on worker2) and points the socket there. This is <b>kube-proxy replacement</b>: one decision per connection instead of per packet.",
        pkt: [card("Service lookup", [["10.96.120.15:80", "2 backends"], ["picked", "10.244.2.30:80"]])],
        cmd: "kubectl -n kube-system exec ds/cilium -c cilium-agent -- cilium-dbg service list" },
      { t: "The first packet is already a Pod-to-Pod packet", go: ["sock.c", "pA.c", "lpA.c", "bpfW.c"], hl: ["bpfW"],
        d: "Look at the destination: <code>10.244.2.30</code>. The ClusterIP <b>never appears on the wire</b>. tcpdump inside the Pod won't show it either.",
        pkt: [ip("10.244.1.10", "10.244.2.30"), tcp("51200", "80", "SYN")] },
      { t: "Off to worker2 through the tunnel", go: ["bpfW.c", "vxW.c", "eW.c", "eW.b", "br.t", "eW2.b", "eW2.c", "vxW2.c", "bpfW2.c", "lpC.c", "pC.c"], tok: "ok", hl: ["pC"],
        d: "From here it's the cross-node trip you already know: wrap, cross, unwrap, policy, deliver.",
        pkt: [ip("10.244.1.10", "10.244.2.30"), tcp("51200", "80", "SYN")] },
      { t: "The app still believes it talks to the Service", go: ["pC.c", "bpfW2.c", "eW2.c", "br.t", "eW.c", "bpfW.c", "pA.c"], tok: "ok", hl: ["pA"],
        d: "Replies come from 10.244.2.30, but the socket was connected to 10.96.120.15, so curl is happy. With <b>kube-proxy</b> instead (Calico module), iptables would DNAT every packet on the node.",
        pkt: [ip("10.244.2.30", "10.244.1.10"), tcp("80", "51200", "SYN, ACK"), card("what curl sees", [["peer", "10.96.120.15:80"]])] },
    ],
  });
}

// =====================================================================
// 5. DNS lookup
// =====================================================================
SCENES.push({
  id: "dns", title: "A DNS lookup, step by step", module: ["06-dns-coredns", "Module 06"],
  intro: "Before curl can connect to <code>web</code>, it needs an IP. Watch the question travel to CoreDNS on another node and back.",
  boxes: [
    ["W", 20, 30, 470, 528, "node", "worker", "172.18.0.2"],
    ["pA", 45, 82, 230, 90, "pod", "pod-a", "10.244.1.10"],
    ["rc", 45, 205, 420, 92, "muted", "/etc/resolv.conf in pod-a", "nameserver 10.96.0.10 · ndots:5"],
    ["sock", 290, 82, 175, 90, "ebpf", "eBPF socket LB", "10.96.0.10 → CoreDNS"],
    ["bpfW", 45, 330, 420, 48, "ebpf", "eBPF + VXLAN", "to control-plane"],
    ["eW", 150, 470, 210, 48, "host", "eth0", "172.18.0.2"],
    ["CP", 510, 30, 470, 528, "node", "control-plane", "172.18.0.4"],
    ["dns", 560, 82, 260, 90, "pod", "coredns", "10.244.0.146 :53"],
    ["api", 560, 230, 260, 70, "svc", "kube-apiserver", "CoreDNS watches Services"],
    ["eCP", 640, 470, 210, 48, "host", "eth0", "172.18.0.4"],
    ["br", 20, 580, 960, 38, "out", "Docker network “kind”", ""],
  ],
  wires: [["pA.r", "sock.l"], ["dns.b", "api.t", "dash"], ["eW.b", "br.t"], ["eCP.b", "br.t"], ["pA.b", "rc.t", "dash"]],
  steps: [
    { t: "Which name do we really ask for?", go: ["pA.c", "rc.c"], tok: "token", hl: ["rc"],
      d: "<code>web</code> has 0 dots, fewer than <code>ndots:5</code>, so the resolver tries the <b>search list</b> first: <code>web.default.svc.cluster.local</code>. A short Service name works only because of this file.",
      pkt: [card("resolver", [["asked", "web"], ["tries first", "web.default.svc.cluster.local"], ["nameserver", "10.96.0.10"]])],
      cmd: "kubectl exec pod-a -- cat /etc/resolv.conf" },
    { t: "A UDP question to the kube-dns Service", go: ["rc.c", "pA.c", "sock.c"], hl: ["sock"],
      d: "The query goes to <code>10.96.0.10:53</code>, the <b>kube-dns Service</b>. Like any Service IP, it belongs to no Pod. The socket load balancer swaps in a CoreDNS Pod.",
      pkt: [ip("10.244.1.10", "10.96.0.10"), udp("40112", "53"), card("DNS query", [["A?", "web.default.svc.cluster.local"]])] },
    { t: "Rewritten to a real CoreDNS Pod", go: ["sock.c", "bpfW.c", "eW.c", "br.t", "eCP.c", "dns.c"], hl: ["dns", "br"],
      d: "Destination is now <code>10.244.0.146</code>, a CoreDNS Pod on control-plane. It travels the cross-node tunnel like any Pod-to-Pod packet.",
      pkt: [ip("10.244.1.10", "10.244.0.146"), udp("40112", "53"), card("DNS query", [["A?", "web.default.svc.cluster.local"]])],
      cmd: "kubectl -n kube-system get pods -l k8s-app=kube-dns -o wide" },
    { t: "CoreDNS answers from memory", go: ["dns.c", "api.c", "dns.c"], tok: "token", hl: ["api", "dns"],
      d: "CoreDNS's <code>kubernetes</code> plugin keeps a live copy of every Service from the API server. It doesn't ask anyone; it answers <code>10.96.120.15</code> with a short TTL (5 s by default).",
      pkt: [card("DNS answer", [["web.default.svc.cluster.local", "A 10.96.120.15"], ["TTL", "5"]])] },
    { t: "Back, with the source put back", go: ["dns.c", "eCP.c", "br.t", "eW.c", "bpfW.c", "sock.c", "pA.c"], tok: "ok", hl: ["pA"],
      d: "eBPF rewrites the reply's source back to <code>10.96.0.10</code>. That matters: a resolver throws away answers from an address it didn't ask. Now curl can connect, which is the Service scene.",
      pkt: [ip("10.96.0.10", "10.244.1.10"), udp("53", "40112"), card("DNS answer", [["A", "10.96.120.15"]])],
      cmd: "kubectl exec pod-a -- nslookup web" },
    { t: "Bonus: why external names are slower", go: ["pA.c", "rc.c"], tok: "token", hl: ["rc"],
      d: "<code>example.com</code> has 1 dot, still under 5, so the resolver first tries <code>example.com.default.svc.cluster.local</code>, then <code>.svc.cluster.local</code>, then <code>.cluster.local</code>: three NXDOMAINs before the real lookup. Module 06 shows how to fix it.",
      pkt: [card("example.com lookups", [["1", "…default.svc.cluster.local → NXDOMAIN"], ["2", "…svc.cluster.local → NXDOMAIN"], ["3", "…cluster.local → NXDOMAIN"], ["4", "example.com → answer"]])] },
  ],
});

// =====================================================================
// 6. NetworkPolicy: identity-based drop
// =====================================================================
{
  const st = twoNodes(
    [["pA", 45, "pod-a", "identity 17423", "lxcA"], ["pB", 275, "pod-b · nginx", "identity 47212", "lxcB"]],
    [["pC", 650, "pod-c", "identity 5571", "lxcC"]],
    { boxes: [["pol", 535, 205, 420, 64, "danger", "Policy for pod-b: allow app=pod-a → TCP 80", "eBPF policy map: (17423, TCP, 80) = allow"]] });
  st.boxes = st.boxes.filter((b) => b[0] !== "lpC");
  st.wires = st.wires.filter((w) => !w[0].startsWith("lpC") && !w[1].startsWith("lpC")).concat([["pC.b", "pol.t", "dash"]]);
  SCENES.push({
    id: "policy", title: "How a NetworkPolicy drops a packet", module: ["09-network-policy", "Module 09"],
    intro: "A policy lets only <code>app=pod-a</code> reach pod-b. pod-c tries anyway. Cilium doesn't compare IPs: it compares <b>identities</b>.",
    ...st,
    steps: [
      { t: "Labels become identities", go: ["pol.c"], tok: "token", hl: ["pA", "pB", "pC", "pol"],
        d: "Cilium turns each unique set of labels into a number: pod-a is 17423, pod-c is 5571. The policy becomes an entry in pod-b's eBPF map: <code>allow 17423 → TCP 80</code>. IPs can change; identities follow the labels.",
        pkt: [card("identities", [["app=pod-a", "17423"], ["app=pod-b", "47212"], ["app=pod-c", "5571"]])],
        cmd: "kubectl -n kube-system exec ds/cilium -c cilium-agent -- cilium-dbg identity list" },
      { t: "pod-c sends to pod-b", go: ["pC.c", "bpfW2.c", "vxW2.c"], hl: ["pC"],
        d: "Out through worker2's eBPF and into the tunnel. The VXLAN header carries pod-c's identity: <b>5571</b>.",
        pkt: [...vx("172.18.0.3", "172.18.0.2", "5571 = pod-c's identity"), ip("10.244.2.30", "10.244.1.20"), tcp("39001", "80", "SYN")] },
      { t: "Across to worker, unwrapped", go: ["vxW2.c", "eW2.c", "br.t", "eW.c", "vxW.c"], hl: ["br"],
        d: "worker unwraps the packet and now knows exactly who sent it, without trusting the source IP.",
        pkt: [ip("10.244.2.30", "10.244.1.20"), tcp("39001", "80", "SYN"), card("from tunnel", [["source identity", "5571 (pod-c)"]])] },
      { t: "Policy map lookup: no match → DROP", go: ["vxW.c", "bpfW.c", "lpB.b"], tok: "drop", hl: ["bpfW", "pol"],
        d: "eBPF looks up <code>(5571, TCP, 80)</code> in pod-b's policy map. No entry. The packet is <b>dropped silently</b>: no reply, so curl in pod-c just waits and times out. Hubble records <code>Policy denied</code>.",
        pkt: [ip("10.244.2.30", "10.244.1.20"), tcp("39001", "80", "SYN"), card("verdict", [["lookup", "(5571, TCP, 80)"], ["result", "DROPPED · Policy denied"]])],
        cmd: "hubble observe --verdict DROPPED --to-pod default/pod-b --last 5" },
      { t: "pod-a tries: allowed", go: ["pA.c", "lpA.c", "bpfW.c", "lpB.c", "pB.c"], tok: "ok", hl: ["pA", "pB"],
        d: "Same node, same check: <code>(17423, TCP, 80)</code> is in the map, so it's delivered. Relabel pod-c to <code>app=pod-a</code> and it would get identity 17423 and be allowed too: policy follows <b>labels</b>, not IPs.",
        pkt: [ip("10.244.1.10", "10.244.1.20"), tcp("45678", "80", "SYN"), card("verdict", [["lookup", "(17423, TCP, 80)"], ["result", "FORWARDED"]])],
        cmd: "kubectl -n kube-system exec ds/cilium -c cilium-agent -- cilium-dbg bpf policy get --all" },
    ],
  });
}

// =====================================================================
// 7. NodePort from your laptop
// =====================================================================
SCENES.push({
  id: "nodeport", title: "From your laptop to a Pod (NodePort)", module: ["05-services", "Module 05"],
  intro: "You run <code>curl localhost:31100</code> on your laptop. The kitchen Pod is on worker2. Count the address rewrites.",
  boxes: [
    ["lap", 20, 30, 300, 120, "out", "your laptop", "curl localhost:31100"],
    ["dk", 20, 200, 300, 90, "kernel", "Docker port mapping", "kind extraPortMappings: 31100 → node"],
    ["CP", 350, 30, 300, 528, "node", "control-plane", "172.18.0.4 (holds the port mapping)"],
    ["bCP", 375, 230, 250, 70, "ebpf", "eBPF on eth0", "NodePort 31100 → kitchen"],
    ["eCP", 400, 470, 200, 48, "host", "eth0", "172.18.0.4"],
    ["W2", 680, 30, 300, 528, "node", "worker2", "172.18.0.3"],
    ["kit", 705, 90, 250, 80, "pod", "kitchen", "10.244.2.30 :80"],
    ["bW2", 705, 230, 250, 70, "ebpf", "eBPF", "unwrap + deliver"],
    ["eW2", 730, 470, 200, 48, "host", "eth0", "172.18.0.3"],
    ["br", 20, 580, 960, 38, "out", "Docker network “kind” 172.18.0.0/16", ""],
  ],
  wires: [["lap.b", "dk.t"], ["eCP.b", "br.t"], ["eW2.b", "br.t"], ["bCP.b", "eCP.t"], ["kit.b", "bW2.t"], ["bW2.b", "eW2.t"]],
  steps: [
    { t: "curl localhost:31100", go: ["lap.c"], hl: ["lap"],
      d: "Your laptop has no idea Kubernetes exists. It just opens a connection to port 31100 on itself.",
      pkt: [ip("127.0.0.1", "127.0.0.1"), tcp("60100", "31100", "SYN")], cmd: "curl -s localhost:31100" },
    { t: "Docker forwards it into the node container", go: ["lap.c", "dk.c", "br.t", "eCP.c"], hl: ["dk", "eCP"],
      d: "kind-config.yaml mapped laptop port 31100 to the <b>control-plane</b> container. Docker opens a new connection from its gateway <code>172.18.0.1</code> to <code>172.18.0.4:31100</code>.",
      pkt: [ip("172.18.0.1", "172.18.0.4"), tcp("41020", "31100", "SYN")], cmd: "docker port k8s-networking-control-plane" },
    { t: "eBPF: “31100 is a NodePort”", go: ["eCP.c", "bCP.c"], hl: ["bCP"],
      d: "Cilium's program on eth0 matches NodePort 31100 to Service <code>kitchen-nodeport</code> and picks a backend: <code>10.244.2.30</code> on worker2. It rewrites the <b>destination</b> to the Pod and the <b>source</b> to this node, so the reply must come back here to be undone.",
      pkt: [ip("172.18.0.4", "10.244.2.30"), tcp("41020", "80", "SYN"), card("NAT table", [["DNAT", "172.18.0.4:31100 → 10.244.2.30:80"], ["SNAT", "172.18.0.1 → 172.18.0.4"]])],
      cmd: "kubectl -n kube-system exec ds/cilium -c cilium-agent -- cilium-dbg service list | grep 31100" },
    { t: "Tunnel to worker2", go: ["bCP.c", "eCP.c", "br.t", "eW2.c", "bW2.c", "kit.c"], tok: "ok", hl: ["kit"],
      d: "Wrapped in VXLAN, across the Docker network, unwrapped, delivered. The kitchen Pod sees a connection from <code>172.18.0.4</code>, not from your laptop. That lost client IP is what <code>externalTrafficPolicy: Local</code> fixes.",
      pkt: [...vx("172.18.0.4", "172.18.0.3", "node identity"), ip("172.18.0.4", "10.244.2.30"), tcp("41020", "80", "SYN")] },
    { t: "The reply undoes every rewrite", go: ["kit.c", "bW2.c", "eW2.c", "br.t", "eCP.c", "bCP.c", "eCP.c", "dk.c", "lap.c"], tok: "ok", hl: ["lap"],
      d: "control-plane's eBPF reverses both rewrites from its NAT table, Docker hands it back, and your laptop sees an answer from <code>127.0.0.1:31100</code>. Three hops, four rewrites, zero idea on your laptop.",
      pkt: [ip("127.0.0.1", "127.0.0.1"), tcp("31100", "60100", "SYN, ACK")] },
  ],
});

// =====================================================================
// 8. hostNetwork vs normal Pods
// =====================================================================
SCENES.push({
  id: "host-network", title: "Why some Pods have the node's IP", module: ["02-pod-networking", "Module 02 · Step 7"],
  intro: "On control-plane, CoreDNS has 10.244.0.146 but kube-apiserver and etcd both show 172.18.0.4. Here's the difference.",
  boxes: [
    ["CP", 20, 30, 960, 588, "node", "control-plane", "node IP 172.18.0.4"],
    ["hostns", 45, 90, 610, 500, "host", "host network namespace", "shared by every hostNetwork Pod"],
    ["api", 70, 150, 170, 70, "svc", "kube-apiserver", "listens :6443"],
    ["etcd", 255, 150, 170, 70, "svc", "etcd", "listens :2379 :2380"],
    ["cil", 440, 150, 190, 70, "ebpf", "cilium agent", "listens :4240 :9962"],
    ["kl", 70, 250, 170, 60, "host", "kubelet", "listens :10250"],
    ["clash", 255, 250, 375, 60, "danger", "a 2nd Pod that wants :6443", "can't start: the port is taken"],
    ["eth", 200, 500, 300, 56, "host", "eth0", "172.18.0.4 · one IP, many ports"],
    ["lxc", 690, 380, 260, 48, "host", "lxc… (veth)", "CoreDNS's private cable"],
    ["dns", 690, 150, 260, 150, "pod", "coredns", "own netns · 10.244.0.146 :53"],
    ["out", 690, 500, 260, 56, "out", "from outside the cluster", "node IP + port works · Pod IP doesn't"],
  ],
  wires: [["dns.b", "lxc.t"], ["lxc.l", "hostns.r", "dash"], ["api.b", "eth.t", "dash"], ["etcd.b", "eth.t", "dash"], ["cil.b", "eth.t", "dash"]],
  steps: [
    { t: "A normal Pod: its own network", go: ["dns.c"], tok: "token", hl: ["dns", "lxc"],
      d: "CoreDNS is a normal Pod: it got its own network namespace, a veth cable and an IP from the CNI (the first scene). It couldn't even start before Cilium existed.",
      pkt: [card("coredns", [["hostNetwork", "false"], ["IP from", "Cilium IPAM, 10.244.0.0/24"], ["interfaces", "lo, eth0"]])] },
    { t: "hostNetwork Pods skip all of that", go: ["api.c", "eth.c"], tok: "token", hl: ["hostns", "api", "etcd", "cil"],
      d: "<code>hostNetwork: true</code> means “don't make me a namespace, use the node's”. kube-apiserver, etcd, the scheduler and the Cilium agent all share the node's network, so <code>kubectl get pods -o wide</code> shows the <b>node IP</b>. They run before any CNI exists, which is how a cluster can boot at all.",
      pkt: [card("kube-apiserver", [["hostNetwork", "true"], ["IP", "172.18.0.4 (the node's)"], ["needs a CNI?", "no"]])],
      cmd: "kubectl get pods -A -o custom-columns=NAME:.metadata.name,HOSTNET:.spec.hostNetwork,IP:.status.podIP" },
    { t: "One IP, told apart by port", go: ["out.c", "eth.c", "api.c"], hl: ["eth", "api"],
      d: "A packet to <code>172.18.0.4:6443</code> reaches the API server; to <code>:2379</code>, etcd. The <b>port</b> is what separates programs sharing one IP, exactly like processes on any Linux machine.",
      pkt: [ip("172.18.0.1", "172.18.0.4"), tcp("50500", "6443", "SYN")],
      cmd: "docker exec k8s-networking-control-plane ss -tlnp | grep -E ':6443|:2379|:10250'" },
    { t: "The price: ports can clash", go: ["clash.c"], tok: "drop", hl: ["clash"],
      d: "Two hostNetwork Pods can't both listen on the same port on one node. The second one fails (or stays Pending if it declares the port). Module 02 Step 7 makes you hit this on purpose.",
      pkt: [card("2nd Pod", [["wants", ":6443"], ["result", "address already in use"]])] },
    { t: "Reaching them from outside", go: ["out.c", "eth.c"], tok: "ok", hl: ["out"],
      d: "hostNetwork Pods are reachable on <b>node IP + port</b> (that's why node firewalls matter). Normal Pods are not: use port-forward, a Service or an Ingress.",
      pkt: [card("from the kind network", [["172.18.0.4:6443", "reachable"], ["10.244.0.146:53", "use the kube-dns Service"]])] },
  ],
});

// =====================================================================
// 9. L7 policy through Envoy
// =====================================================================
{
  const st = twoNodes(
    [["pA", 45, "pod-a · curl", "10.244.1.10", "lxcA"], ["pB", 275, "pod-b · nginx", "10.244.1.20", "lxcB"]], [],
    { boxes: [["env", 535, 200, 420, 90, "mesh", "cilium-envoy (one per node)", "hostNetwork · L7 rule: only GET /"],
      ["hub", 535, 380, 420, 60, "ingress", "Hubble", "gets an HTTP record from Envoy"]],
      wires: [["bpfW.r", "env.l"], ["env.b", "hub.t", "dash"]] });
  st.boxes = st.boxes.filter((b) => !["W2", "eW2", "bpfW2", "vxW2"].includes(b[0]));
  st.boxes.push(["W2", 510, 30, 470, 528, "node", "worker: node-level helpers", "same node as the Pods on the left"]);
  st.boxes.sort((a, b) => (a[0] === "W2" ? -1 : b[0] === "W2" ? 1 : 0));
  st.wires = st.wires.filter((w) => !w[0].startsWith("eW2"));
  SCENES.push({
    id: "envoy", title: "HTTP rules through Envoy", module: ["14-cilium-deep-dive", "Module 14 · Part 1"],
    intro: "pod-b has an L7 rule: pod-a may only send <code>GET /</code>. eBPF can't read HTTP, so it hands these connections to Envoy.",
    ...st,
    steps: [
      { t: "pod-a asks for /secret", go: ["pA.c", "lpA.c", "bpfW.c"], hl: ["pA", "bpfW"],
        d: "<code>curl http://10.244.1.20/secret</code>. eBPF sees TCP to pod-b port 80, and that port has an <b>L7 rule</b>.",
        pkt: [ip("10.244.1.10", "10.244.1.20"), tcp("45678", "80", "PSH"), http("GET /secret")] },
      { t: "Redirected to Envoy, not to pod-b", go: ["bpfW.c", "env.c"], hl: ["env"],
        d: "Instead of delivering, eBPF redirects the connection to the Envoy proxy on <b>this node</b>. Envoy terminates the TCP connection, so pod-a is really talking to Envoy now.",
        pkt: [ip("10.244.1.10", "10.244.1.20"), tcp("45678", "80", "PSH"), http("GET /secret"), card("redirect", [["to", "cilium-envoy proxy port"], ["status line", "1 redirects active"]])],
        cmd: "kubectl -n kube-system exec ds/cilium -c cilium-agent -- cilium-dbg status --verbose | grep -A2 'Proxy Status'" },
      { t: "Envoy says 403 itself", go: ["env.c", "bpfW.c", "lpA.c", "pA.c"], tok: "drop", hl: ["env", "pA"],
        d: "<code>GET /secret</code> isn't allowed, so Envoy answers <b>403 Access denied</b>. nginx in pod-b never sees the request. Compare with an L3/L4 deny, where the packet just vanishes and curl times out.",
        pkt: [ip("10.244.1.20", "10.244.1.10"), tcp("80", "45678", "PSH"), http("HTTP/1.1 403 Forbidden")] },
      { t: "GET / is allowed through", go: ["pA.c", "lpA.c", "bpfW.c", "env.c", "bpfW.c", "lpB.c", "pB.c"], tok: "ok", hl: ["pB"],
        d: "This request matches the rule. Envoy opens its own connection to pod-b and forwards it; nginx answers 200.",
        pkt: [ip("10.244.1.10", "10.244.1.20"), tcp("45678", "80", "PSH"), http("GET /")] },
      { t: "Hubble sees the HTTP details", go: ["env.c", "hub.c"], tok: "token", hl: ["hub"],
        d: "Because Envoy parsed the request, Hubble can show the method, path and status code. Only connections with an L7 rule pay for Envoy; everything else stays pure eBPF.",
        pkt: [card("hubble observe --protocol http", [["GET /secret", "403"], ["GET /", "200"]])],
        cmd: "hubble observe --pod default/pod-b --protocol http --last 6" },
    ],
  });
}

// =====================================================================
// 10. kubectl port-forward in a browser lab
// =====================================================================
SCENES.push({
  id: "port-forward", title: "Why port-forward fails in browser labs", module: ["00-setup", "Module 00 · Step 4b"],
  intro: "Hubble UI opens fine on a laptop, but not in Killercoda or iximiuz Labs. The answer is one address: <code>127.0.0.1</code>.",
  boxes: [
    ["br", 20, 60, 220, 80, "out", "your browser", "somewhere on the internet"],
    ["px", 20, 200, 220, 80, "ingress", "lab web proxy", "https://…-12000.killercoda.com"],
    ["VM", 270, 30, 380, 588, "node", "lab VM", "where you type kubectl"],
    ["eth", 295, 230, 160, 56, "host", "eth0", "VM's real address"],
    ["lo", 470, 230, 160, 56, "host", "lo", "127.0.0.1 (only this VM)"],
    ["kc", 295, 360, 335, 70, "kernel", "kubectl port-forward", "listening on 127.0.0.1:12000"],
    ["K", 680, 30, 300, 588, "node", "the cluster", ""],
    ["api", 705, 110, 250, 64, "svc", "kube-apiserver", ":6443"],
    ["kl", 705, 240, 250, 64, "host", "kubelet", "on the Pod's node"],
    ["ui", 705, 380, 250, 80, "pod", "hubble-ui Pod", "10.244.1.137 :8081"],
  ],
  wires: [["br.b", "px.t"], ["px.r", "eth.l"], ["kc.t", "lo.b", "dash"], ["kc.r", "api.l", "dash"], ["api.b", "kl.t"], ["kl.b", "ui.t"]],
  steps: [
    { t: "kubectl listens on loopback", go: ["kc.c", "lo.c"], tok: "token", hl: ["kc", "lo"],
      d: "<code>Forwarding from 127.0.0.1:12000</code> means kubectl opened a socket on the VM's <b>loopback</b> interface. Loopback only accepts connections that start on this same machine.",
      pkt: [card("listening socket", [["address", "127.0.0.1:12000"], ["reachable from", "this VM only"]])],
      cmd: "ss -tlnp | grep 12000" },
    { t: "The browser comes in through eth0", go: ["br.t", "px.c", "eth.c"], tok: "drop", hl: ["px", "eth"],
      d: "Your browser isn't on the VM. The lab's web proxy connects to the VM's <b>eth0</b> address on port 12000. Nobody listens there, so the connection is refused and the page stays blank.",
      pkt: [ip("lab proxy", "VM eth0 address"), tcp("52000", "12000", "SYN"), card("result", [["eth0:12000", "connection refused"]])] },
    { t: "Listen on every address instead", go: ["kc.c", "eth.c"], tok: "ok", hl: ["kc", "eth", "lo"],
      d: "Restart it with <code>--address 0.0.0.0</code>. <code>0.0.0.0</code> means “every address this machine has”, eth0 included. Then open port 12000 in the lab's port menu.",
      pkt: [card("listening socket", [["address", "0.0.0.0:12000"], ["reachable from", "anyone who can reach the VM"]])],
      cmd: "kubectl -n kube-system port-forward --address 0.0.0.0 svc/hubble-ui 12000:80" },
    { t: "kubectl carries it through the API server", go: ["br.t", "px.c", "eth.c", "kc.c", "api.c", "kl.c"], hl: ["api", "kl"],
      d: "port-forward doesn't route packets. kubectl wraps the bytes into a stream over its existing HTTPS connection to the API server, which passes them to the kubelet on the Pod's node.",
      pkt: [card("stream", [["kubectl → apiserver", "HTTPS :6443"], ["apiserver → kubelet", ":10250"], ["carries", "the browser's HTTP bytes"]])] },
    { t: "kubelet connects inside the Pod", go: ["kl.c", "ui.c"], tok: "ok", hl: ["ui"],
      d: "kubelet connects to port 8081 <b>inside the Pod's network namespace</b> and pipes the bytes both ways. The UI loads. On a cloud VM, prefer an SSH tunnel to the VM's 127.0.0.1 over exposing 0.0.0.0.",
      pkt: [ip("127.0.0.1", "127.0.0.1"), tcp("41234", "8081", "SYN"), card("inside", [["netns", "hubble-ui Pod"]])] },
  ],
});

// =====================================================================
// 11. Calico: routed, no tunnel
// =====================================================================
SCENES.push({
  id: "calico-bgp", title: "Calico: plain routing with BGP", module: ["13-calico-deep-dive", "Module 13"],
  intro: "The Calico lab cluster uses BGP and no tunnel. web-a (worker) calls web-c (worker2) with Pod IPs right on the wire.",
  boxes: [
    ["W", 20, 30, 470, 528, "node", "calico-lab-worker", "172.18.0.3 · block 192.168.110.128/26"],
    ["W2", 510, 30, 470, 528, "node", "calico-lab-worker2", "172.18.0.4 · block 192.168.20.64/26"],
    ["pA", 45, 82, 220, 80, "pod", "web-a", "192.168.110.130"],
    ["cA", 60, 205, 190, 44, "host", "cali1f3a…", "proxy ARP for 169.254.1.1"],
    ["rt", 45, 290, 420, 70, "kernel", "node route table", "192.168.20.64/26 via 172.18.0.4 proto bird"],
    ["fx", 285, 82, 180, 80, "danger", "Felix", "policy as iptables"],
    ["bd", 285, 205, 180, 50, "mesh", "BIRD (BGP)", "TCP 179"],
    ["eW", 150, 470, 210, 48, "host", "eth0", "172.18.0.3"],
    ["pC", 735, 82, 220, 80, "pod", "web-c", "192.168.20.65"],
    ["cC", 750, 205, 190, 44, "host", "cali8e2d…", "veth (host end)"],
    ["rt2", 535, 290, 420, 70, "kernel", "node route table", "192.168.20.65 dev cali8e2d scope link"],
    ["bd2", 535, 205, 180, 50, "mesh", "BIRD (BGP)", "TCP 179"],
    ["eW2", 640, 470, 210, 48, "host", "eth0", "172.18.0.4"],
    ["br", 20, 580, 960, 38, "out", "Docker network “kind” (no tunnel: Pod IPs on the wire)", ""],
  ],
  wires: [["pA.b", "cA.t"], ["cA.b", "rt.t"], ["rt.b", "eW.t"], ["pC.b", "cC.t"], ["cC.b", "rt2.t"], ["rt2.b", "eW2.t"], ["eW.b", "br.t"], ["eW2.b", "br.t"], ["bd.r", "bd2.l", "dash"]],
  steps: [
    { t: "Nodes tell each other their blocks (BGP)", go: ["bd2.c", "bd.c"], tok: "token", hl: ["bd", "bd2", "rt"],
      d: "Calico hands out IPs in <b>/26 blocks</b> per node. BIRD on worker2 tells BIRD on worker: “192.168.20.64/26 is behind me, 172.18.0.4”. worker installs that as a normal kernel route.",
      pkt: [card("BGP UPDATE", [["prefix", "192.168.20.64/26"], ["next hop", "172.18.0.4"]])],
      cmd: "docker exec calico-lab-worker ip route | grep bird" },
    { t: "web-a's gateway doesn't exist", go: ["pA.c"], hl: ["pA"],
      d: "Inside web-a: <code>default via 169.254.1.1 dev eth0</code>. No interface anywhere has 169.254.1.1. Calico doesn't need one.",
      pkt: [ip("192.168.110.130", "192.168.20.65"), tcp("40400", "80", "SYN")],
      cmd: "kubectl exec web-a -- ip route" },
    { t: "Proxy ARP answers for it", go: ["pA.c", "cA.c"], hl: ["cA"],
      d: "web-a ARPs for 169.254.1.1. The cali end of the veth answers with <code>ee:ee:ee:ee:ee:ee</code> (proxy ARP). Any frame sent there lands on the node.",
      pkt: [eth("4a:2c:9b:10:6e:01", "ee:ee:ee:ee:ee:ee"), ip("192.168.110.130", "192.168.20.65"), tcp("40400", "80", "SYN")] },
    { t: "Felix's rules, then the route table", go: ["cA.c", "fx.c", "rt.c"], hl: ["fx", "rt"],
      d: "Felix's iptables chain for web-a (<code>cali-fw-…</code>) checks egress policy. Then ordinary Linux routing: the BGP route says “via 172.18.0.4”.",
      pkt: [ip("192.168.110.130", "192.168.20.65"), tcp("40400", "80", "SYN"), card("route lookup", [["matched", "192.168.20.64/26 via 172.18.0.4"]])] },
    { t: "On the wire with Pod IPs, no wrapper", go: ["rt.c", "eW.c", "br.t", "eW2.c"], hl: ["br"],
      d: "Compare with the VXLAN scene: <b>no outer header</b>. Only the MACs change for the next hop. This works because both nodes share one network; across routers you'd need BGP with the routers, or an IPIP/VXLAN pool.",
      pkt: [eth("02:42:ac:12:00:03", "02:42:ac:12:00:04"), ip("192.168.110.130", "192.168.20.65"), tcp("40400", "80", "SYN")],
      cmd: "docker exec calico-lab-worker2 tcpdump -ni eth0 -c 4 host 192.168.20.65" },
    { t: "worker2 routes it into web-c", go: ["eW2.c", "rt2.c", "cC.c", "pC.c"], tok: "ok", hl: ["rt2", "pC"],
      d: "worker2 has a /32 route per local Pod pointing at its cali interface. Felix's ingress chain (<code>cali-tw-…</code>) checks policy, and web-c receives the packet. Calico: routing. Cilium: eBPF. Same rules, different machinery.",
      pkt: [ip("192.168.110.130", "192.168.20.65"), tcp("40400", "80", "SYN")] },
  ],
});
