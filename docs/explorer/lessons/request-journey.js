// Lesson: one request, end to end.  kubectl exec pod-a -- curl http://kitchen
//
// Every number on the map and every "See the real thing" output was captured on
// the course cluster (Module 00 + scripts/ci-course-apps.sh) on one run, so they
// all agree with each other. Your cluster's IPs and names will differ.
Explorer.lesson({
  id: "request-journey",
  title: "One request, end to end",
  level: "LESSON 1",
  minutes: 8,
  intro: `
    <p class="lead">You type <code>curl http://kitchen</code> inside <dfn data-g="pod">pod-a</dfn>.
    A few milliseconds later the kitchen answers <b>200 OK</b>. In between, your request asked a phone book for an address,
    got an address that doesn't exist anywhere, was quietly sent somewhere else, crossed to another machine inside an envelope,
    and came back the same way.</p>
    <p>Follow it hop by hop. Press <b>Start</b>, then <b>▶</b> to play, or use the arrow keys. Every step has
    <b>See the real thing</b>: the actual output captured on the course cluster.</p>`,
  frames: [
    { x: 30, y: 30, w: 1140, h: 670, title: "kind cluster · k8s-networking", kind: "cluster" },
    { x: 60, y: 185, w: 520, h: 420, title: "Worker node · k8s-networking-worker", sub: "eth0 172.18.0.3 · Pods get 10.244.3.0/24", kind: "node" },
    { x: 620, y: 185, w: 520, h: 420, title: "Worker node · k8s-networking-worker2", sub: "eth0 172.18.0.4 · Pods get 10.244.1.0/24", kind: "node" },
  ],
  things: {
    podA:   { x: 150, y: 290, icon: "pod", label: "pod-a", sub: "10.244.3.120" },
    dns:    { x: 310, y: 290, icon: "pod", label: "CoreDNS", sub: "10.244.3.59" },
    k3:     { x: 470, y: 290, icon: "pod", label: "kitchen-wmfdd", sub: "10.244.3.121" },
    lxcA:   { x: 150, y: 400, chip: true, label: "lxc7c61c59cc626" },
    lxcD:   { x: 310, y: 400, chip: true, label: "lxc" },
    lxcK3:  { x: 470, y: 400, chip: true, label: "lxc" },
    ebpf:   { x: 310, y: 470, chip: true, cls: "ebpf", label: "Cilium eBPF" },
    eth0:   { x: 180, y: 555, chip: true, label: "eth0 172.18.0.3" },
    vx:     { x: 450, y: 555, chip: true, cls: "tunnel", label: "cilium_vxlan" },
    k1:     { x: 710, y: 290, icon: "pod", label: "kitchen-f54t5", sub: "10.244.1.59" },
    k2:     { x: 870, y: 290, icon: "pod", label: "kitchen-kjwv6", sub: "10.244.1.168" },
    shop:   { x: 1030, y: 290, icon: "pod", label: "pizza-shop", sub: "10.244.1.34" },
    lxcK1:  { x: 710, y: 400, chip: true, label: "lxc45cbf513d7ee" },
    lxcK2:  { x: 870, y: 400, chip: true, label: "lxc" },
    lxcS:   { x: 1030, y: 400, chip: true, label: "lxc" },
    ebpf2:  { x: 870, y: 470, chip: true, cls: "ebpf", label: "Cilium eBPF" },
    vx2:    { x: 730, y: 555, chip: true, cls: "tunnel", label: "cilium_vxlan" },
    eth0b:  { x: 1000, y: 555, chip: true, label: "eth0 172.18.0.4" },
    bridge: { x: 600, y: 655, chip: true, label: "kind bridge · Docker network 172.18.0.0/16" },
    svcDNS: { x: 380, y: 112, icon: "svc", size: 40, virtual: true, label: "kube-dns", sub: "10.96.0.10" },
    svcK:   { x: 760, y: 112, icon: "svc", size: 40, virtual: true, label: "Service kitchen", sub: "10.96.206.3" },
  },
  edges: [
    ["podA", "lxcA"], ["dns", "lxcD"], ["k3", "lxcK3"],
    ["lxcA", "ebpf"], ["lxcD", "ebpf"], ["lxcK3", "ebpf"],
    ["ebpf", "vx"], ["vx", "eth0", { via: [[450, 590], [180, 590]] }], ["eth0", "bridge", { via: [[180, 655]] }],
    ["bridge", "eth0b", { via: [[1000, 655]] }], ["eth0b", "vx2", { via: [[1000, 590], [730, 590]] }], ["vx2", "ebpf2"],
    ["ebpf2", "lxcK1"], ["ebpf2", "lxcK2"], ["ebpf2", "lxcS"],
    ["lxcK1", "k1"], ["lxcK2", "k2"], ["lxcS", "shop"],
    ["podA", "svcDNS", { dash: true }], ["svcDNS", "dns", { dash: true }],
    ["podA", "svcK", { dash: true, via: [[150, 150]] }],
    ["svcK", "k1", { dash: true }], ["svcK", "k2", { dash: true }], ["svcK", "k3", { dash: true }],
  ],
  glossary: {
    pod: ["Pod", "The smallest thing Kubernetes runs: one or more containers sharing one network namespace, so one IP address."],
    svc: ["Service", "A stable name and virtual IP in front of a changing set of Pods. Pods come and go; the Service stays."],
    clusterip: ["ClusterIP", "The virtual IP a Service gets. No interface in the cluster owns it: it only exists as a rule."],
    coredns: ["CoreDNS", "The cluster's phone book. Turns names like kitchen into Service IPs. It runs as ordinary Pods."],
    search: ["search list", "Suffixes the Pod tries when a name has fewer than 5 dots (ndots:5): kitchen becomes kitchen.default.svc.cluster.local first."],
    veth: ["veth pair", "A virtual cable with two ends. One end is the Pod's eth0, the other end (lxc…) sits on the node."],
    lxc: ["lxc interface", "Cilium's name for the node's end of a Pod's cable. Cilium attaches its eBPF programs here."],
    ebpf: ["eBPF", "Small programs the Linux kernel runs safely on events, here on every packet. Cilium's whole network is eBPF."],
    socketlb: ["socket load balancing", "Cilium swaps a Service IP for a real Pod IP inside connect(), before any packet exists. No iptables, no kube-proxy."],
    eps: ["EndpointSlice", "The live list of Pod IPs behind a Service. Kubernetes keeps it up to date as Pods come and go."],
    identity: ["security identity", "A number Cilium gives each set of Pod labels (pod-a got 27794). Policy is about identities, not IPs."],
    vxlan: ["VXLAN", "Wrapping a packet inside a UDP packet (port 8472) so it can cross a network that doesn't know Pod IPs."],
    vni: ["VNI", "The VXLAN network identifier in the envelope's header. Cilium writes the sender's security identity into it."],
    mtu: ["MTU", "The biggest packet a link carries. The VXLAN envelope costs 50 bytes, so Pods get 1450 instead of 1500."],
    nat: ["NAT", "Rewriting a packet's addresses. Kubernetes promises none between Pods: the kitchen sees pod-a's real IP."],
    hubble: ["Hubble", "Cilium's observability layer: it records every flow the eBPF programs see. The course's live console reads it."],
    cilium_host: ["cilium_host", "An interface Cilium creates on every node. Pods use its IP as their default gateway."],
  },
  steps: [
    {
      title: "pod-a wants the kitchen",
      lead: "The app knows a name, not an address.",
      focus: [40, 60, 600, 440],
      hl: ["podA"],
      cmd: ["kubectl exec pod-a -- curl -s http://kitchen"],
      body: `<p>Inside <dfn data-g="pod">pod-a</dfn>, curl has one word to go on: <code>kitchen</code>. Computers can't send packets to words.
        Before anything else, curl must turn <code>kitchen</code> into an IP address.</p>
        <p>pod-a lives on the node <b>k8s-networking-worker</b>. The kitchen runs as three Pods, two of them on the <i>other</i> node.
        pod-a doesn't know that, and doesn't need to.</p>`,
      remember: "Apps call names. The network's first job is turning a name into an address.",
    },
    {
      title: "First, ask the phone book",
      lead: "Every Pod's DNS questions go to the same address: 10.96.0.10.",
      focus: [40, 40, 620, 470],
      hl: ["podA", "lxcA", "ebpf", "lxcD", "dns", "svcDNS"],
      path: ["podA", "lxcA", "ebpf", "lxcD", "dns"],
      tag: "A? kitchen.default.svc.cluster.local",
      cmd: ["kubectl exec pod-a -- cat /etc/resolv.conf"],
      out: ["search default.svc.cluster.local svc.cluster.local cluster.local", "nameserver 10.96.0.10", "options ndots:5"],
      body: `<p>Kubernetes wrote pod-a's <code>/etc/resolv.conf</code>: ask <b>10.96.0.10</b>. That's the <dfn data-g="svc">Service</dfn> <code>kube-dns</code>, in front of the
        <dfn data-g="coredns">CoreDNS</dfn> Pods.</p>
        <p><code>kitchen</code> has no dots, so the <dfn data-g="search">search list</dfn> turns it into <code>kitchen.default.svc.cluster.local</code> first.
        The question leaves pod-a, and Cilium sends it straight to a CoreDNS Pod, which happens to be on the same node.</p>`,
      real: [
        { kind: "TERMINAL", title: "pod-a's resolver config, written by the kubelet", cmd: "kubectl exec pod-a -- cat /etc/resolv.conf",
          out: "search default.svc.cluster.local svc.cluster.local cluster.local\nnameserver 10.96.0.10\noptions ndots:5",
          rows: [["nameserver 10.96.0.10", "The kube-dns Service: every Pod asks the same address."], ["search …", "Suffixes tried in order for short names."], ["ndots:5", "Names with fewer than 5 dots try the search list first."]] },
        { kind: "TERMINAL", title: "The phone book is a Service, and its Pods", cmd: "kubectl get svc -n kube-system kube-dns; kubectl -n kube-system get pod -l k8s-app=kube-dns -o wide",
          out: "NAME       TYPE        CLUSTER-IP   PORT(S)\nkube-dns   ClusterIP   10.96.0.10   53/UDP,53/TCP,9153/TCP\n\nNAME                       STATUS    IP            NODE\ncoredns-559f6c778d-djbzf   Running   10.244.3.59   k8s-networking-worker\ncoredns-559f6c778d-pghbv   Running   10.244.3.206  k8s-networking-worker" },
      ],
      why: `Why a Service for DNS? CoreDNS Pods get replaced and their IPs change. Writing a Pod IP into every Pod's resolv.conf would break DNS
        the moment a CoreDNS Pod restarts. A Service IP never changes. (That's Module 04's whole lesson, applied to DNS itself.)`,
      go: { href: "/06-dns-coredns/", text: "Module 06: DNS and CoreDNS" },
    },
    {
      title: "CoreDNS answers: 10.96.206.3",
      lead: "The answer is the kitchen Service's IP, not a Pod's.",
      focus: [40, 40, 620, 470],
      hl: ["podA", "lxcA", "ebpf", "lxcD", "dns", "svcK"],
      path: ["dns", "lxcD", "ebpf", "lxcA", "podA"],
      tag: "A 10.96.206.3",
      tone: "ok",
      cmd: ["kubectl exec pod-a -- dig +short kitchen.default.svc.cluster.local"],
      out: ["10.96.206.3"],
      body: `<p>CoreDNS knows every Service. It answers with the kitchen Service's <dfn data-g="clusterip">ClusterIP</dfn>, <b>10.96.206.3</b>,
        in 0 ms.</p>
        <p>Remember that address. Nothing in the cluster actually has it.</p>`,
      real: [
        { kind: "DNS", title: "The question and the answer", cmd: "kubectl exec pod-a -- dig kitchen.default.svc.cluster.local +noall +answer +stats",
          out: "kitchen.default.svc.cluster.local. 30 IN A\t10.96.206.3\n;; Query time: 0 msec\n;; SERVER: 10.96.0.10#53(10.96.0.10) (UDP)",
          rows: [["30", "Seconds the answer may be cached."], ["A 10.96.206.3", "The Service's ClusterIP."], ["SERVER 10.96.0.10", "Asked through the kube-dns Service."]] },
      ],
      remember: "DNS gives you the Service's IP. Pods stay hidden behind it.",
    },
    {
      title: "The Service IP is a promise, not a place",
      lead: "Cilium swaps it for a real Pod's IP before the first packet even exists.",
      focus: [40, 40, 1120, 600],
      hl: ["podA", "svcK", "k1", "k2", "k3", "ebpf"],
      path: ["podA", "svcK", "k1"],
      tag: "connect(10.96.206.3) → 10.244.1.59",
      tone: "virtual",
      cmd: ["kubectl get endpointslices -l kubernetes.io/service-name=kitchen"],
      out: ["NAME            ADDRESSTYPE   PORTS   ENDPOINTS", "kitchen-2bvct   IPv4          80      10.244.1.168,10.244.1.59,10.244.3.121"],
      body: `<p>curl calls <code>connect()</code> to <b>10.96.206.3:80</b>. No interface, no Pod, no machine owns that IP. The dashed lines on the map
        are a <i>rule</i>, not a cable.</p>
        <p>Cilium's <dfn data-g="ebpf">eBPF</dfn> program hooks <code>connect()</code> itself. It looks up the Service's backends (the
        <dfn data-g="eps">EndpointSlice</dfn>: three kitchen Pods), picks one, <b>10.244.1.59</b> on the other node, and rewrites the destination.
        This is <dfn data-g="socketlb">socket load balancing</dfn>.</p>
        <p>The purple dot isn't a packet: it's that <i>decision</i>, made inside pod-a's own kernel. curl never notices. It still thinks
        it's talking to 10.96.206.3.</p>`,
      real: [
        { kind: "RADAR", title: "Radar's topology: the Service, its Deployment and the 3 Pods it can pick from (a later run, so the Pod names differ)", cmd: "./scripts/visual-lab.sh up   # then Topology \u2192 namespace default", img: "radar/l1-topology.png",
          rows: [["Service kitchen ClusterIP :80", "The promise: one name, one virtual IP."], ["Deployment kitchen 3/3 ready", "Keeps three kitchen Pods running."], ["3 Pods + CiliumEndpoints", "The real places a connection can land; each has a Cilium endpoint."]] },
        { kind: "CILIUM", title: "Cilium's Service table on the worker node", cmd: "kubectl -n kube-system exec <cilium agent on worker> -- cilium-dbg service list",
          out: "ID   Frontend             Service Type   Backend\n8    10.96.206.3:80/TCP   ClusterIP      1 => 10.244.1.59:80/TCP (active)\n                                        2 => 10.244.1.168:80/TCP (active)\n                                        3 => 10.244.3.121:80/TCP (active)",
          rows: [["Frontend", "The ClusterIP:port your app asks for."], ["Backend 1-3", "The real kitchen Pods. Each new connection gets one of them."]] },
        { kind: "PROOF", title: "curl thinks one thing, the network did another", cmd: "kubectl exec pod-a -- curl -s -o /dev/null -w '%{http_code} %{remote_ip}' http://kitchen   # and Hubble at the same moment",
          out: "200 10.96.206.3\n\nDec 25 13:58:42.415: default/pod-a:49556 (ID:27794) -> default/kitchen-59dcddf65b-f54t5:80 (ID:64425) to-overlay FORWARDED (TCP Flags: ACK, PSH)",
          rows: [["remote_ip 10.96.206.3", "What curl believes it connected to."], ["-> kitchen-…-f54t5", "Where the packets really went: a Pod on the other node."]] },
      ],
      why: `<b>Why not just send packets to 10.96.206.3 and translate them on the way?</b> That's what kube-proxy does with iptables: a rule for every
        Service and every backend, checked for every packet. Cilium decides once per connection, inside connect(), so the packets that follow carry
        the real Pod IP from the start. This cluster has <b>no kube-proxy at all</b> (Module 00).`,
      remember: "A ClusterIP exists only as a rule. The packet on the wire carries a real Pod IP.",
      go: { href: "/05-services/", text: "Module 05: Services" },
    },
    {
      title: "Out through the cable",
      lead: "pod-a has one network card, and it's one end of a virtual cable.",
      focus: [40, 160, 560, 420],
      hl: ["podA", "lxcA"],
      path: ["podA", "lxcA"],
      tag: "SYN → 10.244.1.59:80",
      cmd: ["kubectl exec pod-a -- ip -br addr show eth0", "kubectl exec pod-a -- ip route"],
      out: ["eth0@if19   UP   10.244.3.120/32", "default via 10.244.3.51 dev eth0 mtu 1450"],
      body: `<p>pod-a's <code>eth0</code> is one end of a <dfn data-g="veth">veth pair</dfn>. Its other end, <code>lxc7c61c59cc626</code>, sits on the node.
        Whatever goes in one end comes out the other.</p>
        <p>pod-a's only route says: send everything to <b>10.244.3.51</b>, the node's <dfn data-g="cilium_host">cilium_host</dfn>.
        The first packet, a TCP SYN to 10.244.1.59:80, slides down the cable.</p>`,
      real: [
        { kind: "TERMINAL", title: "Both ends of pod-a's cable", cmd: "kubectl exec pod-a -- cat /sys/class/net/eth0/iflink   # then find interface 19 on the node",
          out: "19\n\n$ docker exec k8s-networking-worker ip -o link | grep '^19:'\n19: lxc7c61c59cc626@if18",
          rows: [["eth0@if19", "pod-a's end: its partner is interface 19 on the node."], ["lxc7c61c59cc626@if18", "The node's end: its partner is interface 18 inside pod-a."]] },
        { kind: "TERMINAL", title: "pod-a's address and its one route", cmd: "kubectl exec pod-a -- ip -br addr show eth0; kubectl exec pod-a -- ip route",
          out: "eth0@if19        UP             10.244.3.120/32\ndefault via 10.244.3.51 dev eth0 mtu 1450\n10.244.3.51 dev eth0 scope link",
          rows: [["/32", "A network of one: every packet must go through the gateway."], ["10.244.3.51", "cilium_host on this node."], ["mtu 1450", "50 bytes are kept free for the VXLAN envelope (step 7)."]] },
      ],
      go: { href: "/02-pod-networking/", text: "Module 02: Pod networking" },
    },
    {
      title: "Cilium checks the paperwork",
      lead: "An eBPF program on the cable reads every packet as it arrives.",
      focus: [40, 160, 560, 420],
      hl: ["lxcA", "ebpf"],
      path: ["lxcA", "ebpf"],
      tag: "from identity 27794",
      body: `<p>Cilium attached an <dfn data-g="ebpf">eBPF</dfn> program to <code>lxc7c61c59cc626</code>. In microseconds it answers three questions:</p>
        <ul><li><b>Who sent this?</b> pod-a, whose labels have <dfn data-g="identity">security identity</dfn> <b>27794</b>.</li>
        <li><b>Is it allowed?</b> No network policy blocks it (Module 09 changes that).</li>
        <li><b>Where does 10.244.1.59 live?</b> In <b>10.244.1.0/24</b>, worker2's range. Not here.</li></ul>
        <p>Destination on another node: into the tunnel.</p>`,
      real: [
        { kind: "CILIUM", title: "Identity 27794 is a set of labels", cmd: "kubectl -n kube-system exec <cilium agent on worker> -- cilium-dbg identity get 27794",
          out: "ID      LABELS\n27794   k8s:app=pod-a\n        k8s:io.cilium.k8s.namespace.labels.kubernetes.io/metadata.name=default\n        k8s:io.cilium.k8s.policy.cluster=kind-k8s-networking\n        k8s:io.cilium.k8s.policy.serviceaccount=default\n        k8s:io.kubernetes.pod.namespace=default" },
        { kind: "TERMINAL", title: "Each node owns a slice of Pod IPs", cmd: "kubectl get nodes -o custom-columns=NAME:.metadata.name,IP:.status.addresses[0].address,PODCIDR:.spec.podCIDR",
          out: "NAME                           IP           PODCIDR\nk8s-networking-control-plane   172.18.0.2   10.244.0.0/24\nk8s-networking-worker          172.18.0.3   10.244.3.0/24\nk8s-networking-worker2         172.18.0.4   10.244.1.0/24" },
      ],
      why: `<b>Why identities instead of IPs?</b> Pod IPs change every time a Pod restarts. Labels don't. Every Pod with <code>app=pod-a</code> shares
        identity 27794, so a policy written for that label keeps working through any number of restarts, without rewriting a single rule.`,
      go: { href: "/07-ebpf-mastery/", text: "Module 07: eBPF" },
    },
    {
      title: "Into the tunnel",
      lead: "The packet goes inside an envelope addressed to the other node.",
      focus: [40, 330, 1120, 360],
      hl: ["ebpf", "vx", "eth0"],
      path: ["ebpf", "vx", "eth0"],
      tag: "VXLAN · vni 27794",
      body: `<p>The network between the nodes knows node IPs (172.18.0.x), not Pod IPs (10.244.x.x). So Cilium wraps the packet in a
        <dfn data-g="vxlan">VXLAN</dfn> envelope:</p>
        <ul><li><b>Outside:</b> 172.18.0.3 → 172.18.0.4, UDP port 8472.</li>
        <li><b>Inside, untouched:</b> 10.244.3.120 → 10.244.1.59, <code>GET / HTTP/1.1</code>.</li></ul>
        <p>Look at the envelope's <dfn data-g="vni">VNI</dfn>: <b>27794</b>. That's pod-a's identity. Cilium writes the sender's identity on the
        envelope itself.</p>`,
      real: [
        { kind: "TCPDUMP", title: "The real envelope on worker's eth0", cmd: "kubectl debug node/k8s-networking-worker --profile=sysadmin --image=nicolaka/netshoot -- tcpdump -nni eth0 -A 'udp port 8472'",
          out: "13:59:13.955749 IP 172.18.0.3.43865 > 172.18.0.4.8472: VXLAN, flags [I] (0x08), vni 27794\nIP 10.244.3.120.43672 > 10.244.1.59.80: Flags [P.], seq 1:72, ack 1, win 64, length 71: HTTP: GET / HTTP/1.1\n......GET / HTTP/1.1\nHost: kitchen",
          rows: [["172.18.0.3 > 172.18.0.4.8472", "The envelope: node to node, VXLAN port."], ["vni 27794", "pod-a's security identity."], ["10.244.3.120 > 10.244.1.59.80", "The original packet, Pod to Pod, unchanged."], ["Host: kitchen", "The HTTP request still says kitchen."]] },
      ],
      why: `<b>The 50-byte tax.</b> The envelope adds 50 bytes of headers. Node links carry 1500 bytes, so Pods are given an <dfn data-g="mtu">MTU</dfn>
        of 1450 (you saw <code>mtu 1450</code> in pod-a's route). Get this wrong and small requests work while big ones mysteriously hang:
        a classic 3 AM incident (Module 12).`,
      remember: "Across nodes, Pod packets travel inside node-to-node envelopes. The inside is never changed.",
      go: { href: "/03-pod-to-pod/", text: "Module 03: Pod to Pod across nodes" },
    },
    {
      title: "Across the bridge",
      lead: "In kind, the 'data center network' is one Docker bridge.",
      focus: [40, 470, 1120, 240],
      hl: ["eth0", "bridge", "eth0b"],
      path: ["eth0", "bridge", "eth0b"],
      tag: "172.18.0.3 → 172.18.0.4",
      body: `<p>The envelope leaves the worker through <code>eth0</code>, crosses the Docker bridge your three kind "machines" are plugged into,
        and arrives at worker2's <code>eth0</code>.</p>
        <p>In a real cloud this would be the VPC network between virtual machines. The envelope works the same way: the network in the middle
        only ever sees node IPs.</p>`,
      real: [
        { kind: "TERMINAL", title: "Your three 'machines' and their addresses", cmd: "docker ps --format '{{.Names}}'; kubectl get nodes -o wide",
          out: "k8s-networking-control-plane   172.18.0.2\nk8s-networking-worker          172.18.0.3\nk8s-networking-worker2         172.18.0.4" },
      ],
      go: { href: "/01-linux-networking/", text: "Module 01: build a bridge by hand" },
    },
    {
      title: "Unwrap, check again, deliver",
      lead: "worker2 opens the envelope and sees who sent it.",
      focus: [600, 160, 560, 470],
      hl: ["eth0b", "vx2", "ebpf2", "lxcK1", "k1"],
      path: ["eth0b", "vx2", "ebpf2", "lxcK1", "k1"],
      tag: "SYN → 10.244.1.59:80",
      body: `<p><code>cilium_vxlan</code> on worker2 removes the envelope. Cilium reads VNI <b>27794</b>: from pod-a. It checks the kitchen's
        rules for traffic coming <i>in</i>, then hands the packet down <code>lxc45cbf513d7ee</code>, the node's end of the kitchen Pod's cable.</p>
        <p>The kitchen sees the request come from <b>10.244.3.120</b>, pod-a's real address. No <dfn data-g="nat">NAT</dfn> anywhere between
        Pods: that's one of Kubernetes' golden rules.</p>`,
      real: [
        { kind: "HUBBLE", title: "Hubble saw both sides of the tunnel", cmd: "hubble observe --from-pod default/pod-a --to-pod default/kitchen-59dcddf65b-f54t5",
          out: "default/pod-a:43680 (ID:27794) -> default/kitchen-59dcddf65b-f54t5:80 (ID:64425) to-overlay FORWARDED (TCP Flags: SYN)\ndefault/pod-a:43680 (ID:27794) -> default/kitchen-59dcddf65b-f54t5:80 (ID:64425) to-endpoint FORWARDED (TCP Flags: SYN)",
          rows: [["to-overlay", "Seen on worker: the packet went into the tunnel."], ["to-endpoint", "Seen on worker2: delivered into the kitchen Pod."], ["ID:27794 → ID:64425", "pod-a's identity to the kitchen's identity."]] },
        { kind: "APP", title: "What the kitchen saw: its reply echoes the request (from the step 7 capture)", cmd: "",
          out: "IP: 10.244.1.59\nRemoteAddr: 10.244.3.120:43672\nGET / HTTP/1.1\nHost: kitchen",
          rows: [["RemoteAddr 10.244.3.120", "pod-a's real IP: no NAT between Pods."]] },
      ],
      go: { href: "/09-network-policy/", text: "Module 09: policy, where this check says no" },
    },
    {
      title: "200 OK, all the way back",
      lead: "The answer makes the same trip in reverse.",
      focus: [40, 40, 1120, 660],
      hl: ["k1", "lxcK1", "ebpf2", "vx2", "eth0b", "bridge", "eth0", "vx", "ebpf", "lxcA", "podA"],
      path: ["k1", "lxcK1", "ebpf2", "vx2", "eth0b", "bridge", "eth0", "vx", "ebpf", "lxcA", "podA"],
      tag: "HTTP/1.1 200 OK · vni 64425",
      tone: "ok",
      cmd: ["kubectl exec pod-a -- curl -s -o /dev/null -w '%{http_code} %{remote_ip}\\n' http://kitchen"],
      out: ["200 10.96.206.3"],
      body: `<p>The kitchen replies to 10.244.3.120. worker2 puts it in an envelope with VNI <b>64425</b>, the kitchen's identity, sends it across the
        bridge, and worker unwraps it. The packets carried the kitchen's real IP the whole way, yet curl reports 10.96.206.3: Cilium did its swap
        at the <i>socket</i>, so the socket still remembers the address curl asked for. Nothing on the wire ever needed rewriting.</p>
        <p>Total: about a millisecond. Two nodes, two eBPF checks, one envelope each way.</p>`,
      real: [
        { kind: "TCPDUMP", title: "The reply, in its own envelope", cmd: "(same capture as step 7)",
          out: "13:59:13.956051 IP 172.18.0.4.51181 > 172.18.0.3.8472: VXLAN, flags [I] (0x08), vni 64425\nIP 10.244.1.59.80 > 10.244.3.120.43672: Flags [P.], seq 1:300, ack 72, length 299: HTTP: HTTP/1.1 200 OK",
          rows: [["vni 64425", "The kitchen's identity this time."], ["0.3 ms later", "13:59:13.955749 → .956051: request in, reply out."]] },
      ],
      remember: "Request and reply each cross in their own envelope, stamped with the sender's identity.",
    },
    {
      title: "Every hop was on camera",
      lead: "Hubble recorded all of it. You can watch it live.",
      focus: [0, 0, 1200, 760],
      hl: [],
      cmd: ["./scripts/visual-lab.sh up"],
      out: ["✅ Open this page and keep it open while you learn:", "   🎙️  http://localhost:8080"],
      body: `<p>The eBPF programs that made every decision also reported every one of them to <dfn data-g="hubble">Hubble</dfn>. The course's live network
        console turns that stream into one sentence per connection:</p>
        <p><code>📦 pod-a ─▶ 🍽️ kitchen-f54t5 :80 (a Pod of Service 'kitchen') 🚇 across nodes (worker → worker2) 🔌 connecting</code></p>
        <p>Now that you know what each word means, run it on your own cluster and watch your requests travel.</p>`,
      real: [
        { kind: "RADAR", title: "Radar's live traffic map: pod-a calling the kitchen (a later run of the same scene)", cmd: "./scripts/visual-lab.sh up   # then open http://localhost:9280/traffic?focus=default/kitchen", img: "radar/l1-traffic.png",
          rows: [["pod-a → kitchen · 239", "pod-a's connections to the kitchen Service's Pods in the last 5 minutes."], ["orange dashes", "Radar's hot path: the busiest edge, not a drop."], ["flow table", "Each connection Hubble saw: pod-a → kitchen-…, TCP:80, Forwarded."]] }
      ],
      go: { href: "https://github.com/vellankikoti/k8s-networking-zero-to-hero/blob/main/visual-lab/README.md", text: "The live network console" },
    },
  ],
  end: {
    title: "You followed one request from start to finish",
    html: `<ol>
      <li><b>Name → address:</b> the Pod asks CoreDNS through the kube-dns Service (10.96.0.10).</li>
      <li><b>The answer is a Service IP</b> (10.96.206.3) that no machine owns.</li>
      <li><b>Cilium swaps it inside connect()</b> for a real Pod IP. No kube-proxy, no iptables.</li>
      <li><b>Out the veth cable</b> to the node, where eBPF checks identity and policy.</li>
      <li><b>Across nodes in a VXLAN envelope</b>, stamped with the sender's identity. The inside never changes.</li>
      <li><b>Unwrapped, checked again, delivered</b> with the real source IP: no NAT between Pods.</li></ol>
      <p>Each of these is a module with hands-on labs:
      <a href="/02-pod-networking/">02</a> · <a href="/03-pod-to-pod/">03</a> · <a href="/05-services/">05</a> ·
      <a href="/06-dns-coredns/">06</a> · <a href="/07-ebpf-mastery/">07</a> · <a href="/09-network-policy/">09</a></p>`,
    cmd: ["kubectl exec pod-a -- curl -s http://kitchen   # now you know every hop"],
  },
});
