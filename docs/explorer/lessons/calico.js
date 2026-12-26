// Lesson: the postal service that gossips.  Calico: plain routes, BGP and iptables (Module 13).
//
// Every output was captured on Module 13's own cluster (calico-lab: kind, Calico
// via the Tigera operator, kube-proxy on) on one run. Your IPs will differ.
Explorer.lesson({
  id: "calico",
  title: "Calico: plain routes, BGP gossip and iptables",
  level: "LESSON 11",
  minutes: 8,
  intro: `
    <p class="lead">Lessons 1–10 used Cilium. Calico solves the same problems differently: <b>no tunnel</b> by default, just ordinary Linux routes,
    learned by the nodes gossiping with <dfn data-g="bgp">BGP</dfn>. Policies become <dfn data-g="iptables">iptables</dfn> rules, written by
    <dfn data-g="felix">Felix</dfn>.</p>
    <p>You'll follow a Pod's IP from its block, see its odd "fake gateway", read the routes BGP taught the node, watch them vanish when a node
    goes silent, and find a NetworkPolicy as iptables rules.</p>`,
  frames: [
    { x: 30, y: 30, w: 1140, h: 690, title: "kind cluster calico-lab · Calico, BGP mesh, kube-proxy (iptables)", kind: "cluster" },
    { x: 60, y: 110, w: 520, h: 520, title: "calico-lab-worker", sub: "172.18.0.4 · block 192.168.209.0/26", kind: "node" },
    { x: 620, y: 110, w: 520, h: 520, title: "calico-lab-worker2", sub: "172.18.0.3 · block 192.168.190.0/26", kind: "node" },
  ],
  things: {
    webA:  { x: 160, y: 200, icon: "pod", size: 46, label: "web-a", sub: "192.168.209.1/32" },
    webB:  { x: 420, y: 200, icon: "pod", size: 46, label: "web-b", sub: "192.168.209.2/32" },
    caliA: { x: 160, y: 320, chip: true, label: "calia150d993dd4", sub: "ee:ee:ee:ee:ee:ee" },
    caliB: { x: 420, y: 320, chip: true, cls: "ebpf", label: "caliddeaa362342", sub: "Felix's iptables" },
    rt1:   { x: 290, y: 420, chip: true, label: "routing table" },
    bird1: { x: 160, y: 530, chip: true, cls: "tunnel", label: "BIRD (BGP)" },
    felix: { x: 420, y: 530, chip: true, label: "Felix" },
    eth1:  { x: 510, y: 420, chip: true, label: "eth0" },
    webC:  { x: 880, y: 200, icon: "pod", size: 46, label: "web-c", sub: "192.168.190.2" },
    caliC: { x: 880, y: 320, chip: true, label: "cali…" },
    rt2:   { x: 880, y: 420, chip: true, label: "routing table" },
    bird2: { x: 880, y: 530, chip: true, cls: "tunnel", label: "BIRD (BGP)" },
    eth2:  { x: 690, y: 420, chip: true, label: "eth0" },
  },
  edges: [
    ["webA", "caliA"], ["webB", "caliB"], ["caliA", "rt1", { via: [[160, 420]] }], ["caliB", "rt1", { via: [[420, 420]] }],
    ["rt1", "eth1"], ["eth1", "eth2"], ["eth2", "rt2"], ["rt2", "caliC"], ["caliC", "webC"],
    ["bird1", "bird2", { dash: true, via: [[160, 600], [880, 600]] }], ["bird1", "rt1", { dash: true }], ["bird2", "rt2", { dash: true }], ["felix", "caliB", { dash: true }],
  ],
  glossary: {
    block: ["IPAM block", "Calico hands each node a /26 (64 addresses) from the pool. When a node fills one, it claims another."],
    bgp: ["BGP", "The routing protocol of the internet. Each Calico node runs BIRD and tells its peers: 'send traffic for my blocks to me'."],
    felix: ["Felix", "Calico's per-node agent. It programs routes, cali interfaces and iptables rules from Kubernetes objects."],
    iptables: ["iptables", "Linux's classic packet filter: chains of rules checked one by one. Felix and kube-proxy both write to it."],
    proxyarp: ["proxy ARP", "The node answers ARP for an address it doesn't have. Calico uses it to play the gateway 169.254.1.1 for every Pod."],
    holdtimer: ["hold timer", "How long a BGP speaker waits without hearing from a peer before declaring it dead and removing its routes."],
  },
  steps: [
    {
      title: "Every node gets a block",
      lead: "Calico ignores the node's podCIDR and hands out /26 blocks of its own.",
      focus: [20, 20, 1160, 720],
      hl: ["webA", "webB", "webC"],
      cmd: ["kubectl get nodes -o custom-columns=NODE:.metadata.name,K8S_POD_CIDR:.spec.podCIDR", "kubectl get blockaffinities.crd.projectcalico.org -o custom-columns=NODE:.spec.node,BLOCK:.spec.cidr,STATE:.spec.state", "kubectl get pods -o wide"],
      out: ["calico-lab-worker          192.168.2.0/24", "calico-lab-worker2         192.168.1.0/24", "NODE                       BLOCK                STATE", "calico-lab-worker          192.168.209.0/26     confirmed", "calico-lab-worker2         192.168.190.0/26     confirmed", "web-a   1/1   Running   192.168.209.1   calico-lab-worker", "web-b   1/1   Running   192.168.209.2   calico-lab-worker", "web-c   1/1   Running   192.168.190.2   calico-lab-worker2"],
      body: `<p>Kubernetes gave worker a podCIDR of 192.168.2.0/24, but web-a got <b>192.168.209.1</b>. Calico's own IPAM hands each node an
        <dfn data-g="block">IPAM block</dfn> of 64 addresses, recorded as a <code>BlockAffinity</code>.</p>
        <p>That's the "why doesn't my Pod IP match the node's podCIDR?" mystery, solved. A node that fills its block claims another one.</p>`,
      go: { href: "/13-calico-deep-dive/", text: "Module 13: Calico deep dive" },
    },
    {
      title: "The fake gateway",
      lead: "Every Pod's gateway is 169.254.1.1, an address nobody has.",
      focus: [40, 100, 560, 300],
      hl: ["webA", "caliA"],
      path: ["webA", "caliA"],
      tag: "who has 169.254.1.1?",
      tone: "virtual",
      cmd: ["kubectl exec web-a -- ip -br addr show eth0", "kubectl exec web-a -- ip route", "kubectl exec web-a -- ip neigh"],
      out: ["eth0@if6         UP             192.168.209.1/32", "default via 169.254.1.1 dev eth0", "169.254.1.1 dev eth0 scope link", "169.254.1.1 dev eth0 lladdr ee:ee:ee:ee:ee:ee REACHABLE"],
      body: `<p>web-a's address is a <b>/32</b>: it has no neighbours at all. Everything goes to 169.254.1.1, and the MAC that answers is
        <code>ee:ee:ee:ee:ee:ee</code>.</p>
        <p>That's the node's end of the cable, a <code>cali…</code> interface with <dfn data-g="proxyarp">proxy ARP</dfn> switched on. It answers
        "that's me" for any address, so every packet lands on the node's routing table.</p>`,
      real: [
        { kind: "TERMINAL", title: "The node side: every cali cable has the same MAC, and proxy ARP on", cmd: "docker exec calico-lab-worker ip -br link | grep cali; cat /proc/sys/net/ipv4/conf/$CALI/proxy_arp",
          out: "calie7365c47ce6@if2 UP             ee:ee:ee:ee:ee:ee <BROADCAST,MULTICAST,UP,LOWER_UP>\ncalia150d993dd4@if2 UP             ee:ee:ee:ee:ee:ee <BROADCAST,MULTICAST,UP,LOWER_UP>\ncaliddeaa362342@if2 UP             ee:ee:ee:ee:ee:ee <BROADCAST,MULTICAST,UP,LOWER_UP>\n1" },
      ],
      go: { href: "?lesson=pod-network", text: "Compare: Cilium's gateway in Lesson 5" },
    },
    {
      title: "Plain routes, taught by gossip",
      lead: "One route per local Pod, one route per remote block, learned by BGP.",
      focus: [40, 100, 1120, 560],
      hl: ["rt1", "bird1", "bird2"],
      cmd: ["docker exec calico-lab-worker ip route"],
      out: ["192.168.161.192/26 via 172.18.0.2 dev eth0 proto bird", "192.168.190.0/26 via 172.18.0.3 dev eth0 proto bird", "192.168.209.0 dev calie7365c47ce6 scope link", "blackhole 192.168.209.0/26 proto bird", "192.168.209.1 dev calia150d993dd4 scope link", "192.168.209.2 dev caliddeaa362342 scope link"],
      body: `<p>The node's routing table tells the whole story:</p>
        <ul><li><b>Each local Pod</b>: a /32 route straight to its cali cable.</li>
        <li><b>Each other node's block</b>: <code>via</code> that node's IP, marked <code>proto bird</code>. <dfn data-g="bgp">BGP</dfn> taught it.</li>
        <li><b>Its own block</b>: a blackhole, so an unused address is dropped instead of bouncing around.</li></ul>`,
      real: [
        { kind: "BIRD", title: "Ask the BGP speaker directly", cmd: "kubectl exec -n calico-system $NODEPOD -c calico-node -- birdcl -s /var/run/calico/bird.ctl show protocols",
          out: "BIRD v0.3.3+birdv1.6.8 ready.\nname     proto    table    state  since       info\nstatic1  Static   master   up     11:58:11\nkernel1  Kernel   master   up     11:58:11\ndevice1  Device   master   up     11:58:11\ndirect1  Direct   master   up     11:58:11\nMesh_172_18_0_2 BGP      master   up     11:58:13    Established\nMesh_172_18_0_3 BGP      master   up     11:58:13    Established",
          rows: [["Mesh_172_18_0_2 / _3", "A BGP session to each other node: a full mesh."], ["Established", "The session is up and exchanging routes."]] },
        { kind: "BIRD", title: "Where each route came from", cmd: "birdcl -s /var/run/calico/bird.ctl show route",
          out: "192.168.209.0/26   blackhole [static1 11:58:11] * (200)\n192.168.209.1/32   dev calia150d993dd4 [kernel1 11:58:21] * (10)\n192.168.161.192/26 via 172.18.0.2 on eth0 [Mesh_172_18_0_2 11:58:13] * (100/0) [i]\n192.168.190.0/26   via 172.18.0.3 on eth0 [Mesh_172_18_0_3 11:58:13] * (100/0) [i]" },
      ],
      remember: "Calico's default network is just routes: each node tells the others, by BGP, which blocks live behind it.",
    },
    {
      title: "No tunnel on the wire",
      lead: "Pod IPs travel bare between nodes. No envelope inside an envelope.",
      focus: [20, 100, 1160, 560],
      hl: ["webA", "eth1", "eth2", "webC"],
      path: ["webA", "caliA", "rt1", "eth1", "eth2", "rt2", "caliC", "webC"],
      tag: "192.168.209.1 → 192.168.190.2",
      tone: "ok",
      cmd: ["tcpdump -ni eth0 -c 4 icmp   # on calico-lab-worker", "kubectl exec web-a -- ping -c2 $WEB_C"],
      out: ["12:04:59.569258 IP 192.168.209.1 > 192.168.190.2: ICMP echo request, id 28371, seq 1, length 64", "12:04:59.569323 IP 192.168.190.2 > 192.168.209.1: ICMP echo reply, id 28371, seq 1, length 64"],
      body: `<p>On the node's network card, the packet carries the <b>Pod</b> IPs directly. Compare Lesson 1, where Cilium wrapped the same kind of
        packet in VXLAN between node IPs.</p>
        <p>No wrapping means less overhead and packets any network tool can read. The price: the network between nodes must route Pod IPs, which
        is easy on one L2 network like kind's, and needs BGP to your routers (or a tunnel) elsewhere.</p>`,
      real: [
        { kind: "TCPDUMP", title: "Same cluster, Module 13's second pool with VXLAN on: now there is an envelope", cmd: "tcpdump -ni eth0 -c 2 udp port 4789   # while tun-a pings tun-c",
          out: "12:07:50.353180 IP 172.18.0.4.54874 > 172.18.0.3.4789: VXLAN, flags [I] (0x08), vni 4096\nIP 10.10.209.1 > 10.10.190.1: ICMP echo request, id 61174, seq 1, length 64\n12:07:50.353279 IP 172.18.0.3.54874 > 172.18.0.4.4789: VXLAN, flags [I] (0x08), vni 4096\nIP 10.10.190.1 > 10.10.209.1: ICMP echo reply, id 61174, seq 1, length 64",
          rows: [["172.18.0.4 > 172.18.0.3 …4789", "The outer envelope: node to node, UDP 4789."], ["10.10.209.1 > 10.10.190.1", "The Pods, inside. A pool can choose per subnet."]] },
      ],
      go: { href: "?lesson=request-journey", text: "Compare: Cilium's VXLAN in Lesson 1" },
    },
    {
      title: "A node goes silent",
      lead: "Freeze worker2. When BGP's hold timer runs out, its routes disappear.",
      focus: [20, 100, 1160, 560],
      hl: ["bird1", "bird2", "rt1", "webC"],
      path: ["webA", "caliA", "rt1"],
      tag: "no route to 192.168.190.2",
      tone: "bad",
      cmd: ["docker pause calico-lab-worker2", "until ! docker exec calico-lab-worker ip route | grep -q \"via 172.18.0.3\"; do date +%T; docker exec calico-lab-worker ip route | grep proto | grep -v blackhole; sleep 15; done", "echo \"💥 routes to worker2's blocks are GONE\"", "kubectl exec web-a -- ping -c2 -W1 $WEB_C || echo \"✋ no route, so the ping fails: exactly what we expected\"", "docker unpause calico-lab-worker2"],
      out: ["11:59:09", "192.168.161.192/26 via 172.18.0.2 dev eth0 proto bird metric 1024", "192.168.190.0/26 via 172.18.0.3 dev eth0 proto bird metric 1024", "11:59:24", "(… still there every 15 s …)", "12:02:25", "192.168.190.0/26 via 172.18.0.3 dev eth0 proto bird metric 1024", "💥 routes to worker2's blocks are GONE", "2 packets transmitted, 0 received, 100% packet loss", "✋ no route, so the ping fails: exactly what we expected"],
      body: `<p><code>docker pause</code> freezes the whole node, so its BIRD stops talking. Nothing happens at first: BGP only gives up on a silent peer
        when its <dfn data-g="holdtimer">hold timer</dfn> expires: here about three and a half minutes. Then worker's BIRD withdraws the routes to worker2's blocks, and the ping has
        nowhere to go.</p>
        <p>Unpause, and the session comes back and the routes return. In Calico's default mode, <b>BGP is the network</b>.</p>`,
    },
    {
      title: "kube-proxy is back",
      lead: "Here Services are iptables rules again, chosen by random probability.",
      focus: [40, 100, 560, 560],
      hl: ["rt1", "caliB"],
      cmd: ["docker exec calico-lab-worker iptables-save | grep KUBE-SVC-LOLE4ISW44XBNF3G"],
      out: ["-A KUBE-SVC-LOLE4ISW44XBNF3G -m comment --comment \"default/web -> 192.168.190.2:80\" -m statistic --mode random --probability 0.50000000000 -j KUBE-SEP-RWX22FTM56VB76XP", "-A KUBE-SVC-LOLE4ISW44XBNF3G -m comment --comment \"default/web -> 192.168.209.2:80\" -j KUBE-SEP-6QDH5YYYOMKKDOQ4"],
      body: `<p>Module 13's cluster keeps kube-proxy, so the <code>web</code> Service (10.96.200.11) is a chain of <dfn data-g="iptables">iptables</dfn>
        rules. With two backends: jump to the first with probability 0.5, otherwise fall through to the second.</p>
        <p>Every Service and every endpoint adds rules, checked in order. Scaling CoreDNS to 10 replicas took the node from <b>395</b> to <b>658</b>
        lines of iptables. Cilium's map lookup (Lesson 10) costs the same with 10 Services or 10,000.</p>`,
    },
    {
      title: "A NetworkPolicy, as iptables",
      lead: "Felix turns the policy into a chain on web-b's cali cable, with an ipset of who's allowed.",
      focus: [40, 100, 560, 560],
      hl: ["webB", "caliB", "felix", "webA"],
      path: ["webA", "caliA", "rt1", "caliB", "webB"],
      tag: "allowed: web-a",
      tone: "ok",
      cmd: ["kubectl apply -f 13-calico-deep-dive/manifests/policy-default-deny.yaml -f 13-calico-deep-dive/manifests/policy-allow-web-a.yaml", "docker exec calico-lab-worker iptables-save | grep 'KubernetesNetworkPolicy default/web-allow-web-a' | head -1", "ipset list | grep -A8 '^Name: cali40s'"],
      out: ["-A cali-pi-_woLxC8VHx7rp62SsRQn -p tcp -m comment --comment \"cali:-7ZgoNUexSmlH-mS\" -m comment --comment \"KubernetesNetworkPolicy default/web-allow-web-a ingress\" -m set …", "Name: cali40s:DIh7nl157AkwZmQm-8FGHb_", "Type: hash:net", "Number of entries: 1", "Members:", "192.168.209.1"],
      body: `<p><dfn data-g="felix">Felix</dfn> builds a chain for each policy (<code>cali-pi-…</code>), hooks it into the chain for web-b's cable
        (<code>cali-tw-caliddeaa362342</code>), and keeps the allowed Pods' IPs in an <b>ipset</b>. Here the set holds one member:
        <b>192.168.209.1</b>, web-a.</p>
        <p>Where Cilium matches an <i>identity</i> number (Lesson 10), Calico matches <i>IP addresses</i>, and Felix updates the ipset as Pods come and go.</p>`,
      real: [
        { kind: "RADAR", title: "Radar on the Calico cluster: web-a forwarded, web-c dropped (a later run of the same policies, last 1 minute)", cmd: "# Radar, run like ./scripts/visual-lab.sh does, with a kubeconfig for calico-lab; then Live Traffic, 1 minute", img: "radar/l11-traffic.png",
          rows: [["calico (top left)", "Radar's flow source here is Calico's Goldmane, the same service Whisker reads. No Hubble needed."], ["web-a → web-b", "Forwarded: matched web-allow-web-a."], ["web-c → web-b", "Dropped by web-b's default deny."], ["No HTTP detail", "Calico flows are L3/L4: ports and verdicts, not URLs."]] },
        { kind: "WHISKER", title: "Calico Whisker: web-a allowed, web-c denied by web-b (same run)", cmd: "kubectl port-forward -n calico-system svc/whisker 8081:8443   # open https://localhost:8081", img: "shots/l11-whisker.png",
          rows: [["Deny · web-c → web-b · Destination", "web-b's side denied it: the default-deny policy."], ["Allow · web-c → web-b · Source", "web-c's own side let the SYN out: the policies here are ingress-only."], ["Allow · web-a → web-b", "Matched web-allow-web-a."]] },
      ],
      go: { href: "?lesson=network-policy", text: "Compare: the same policy on Cilium, Lesson 3" },
    },
  ],
  end: {
    title: "You took Calico apart",
    html: `<ol>
      <li><b>IPAM blocks</b>: each node claims /26 blocks, independent of the node's podCIDR.</li>
      <li><b>The fake gateway</b> 169.254.1.1 is answered by proxy ARP on the node's cali cable.</li>
      <li><b>Plain routes</b>: a /32 per local Pod, a block route per node, learned by BGP (BIRD).</li>
      <li><b>No tunnel by default</b>: Pod IPs on the wire. VXLAN per pool when the network can't route them.</li>
      <li><b>BGP is the network</b>: a silent node loses its routes when the hold timer expires.</li>
      <li><b>Felix writes iptables</b>: policies as chains plus ipsets of IPs; Whisker shows the verdicts.</li></ol>
      <p>Hands on: <a href="/13-calico-deep-dive/">Module 13</a>, including the honest Calico vs Cilium comparison.</p>`,
    cmd: ["docker exec calico-lab-worker ip route | grep bird"],
  },
});
