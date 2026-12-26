// Lesson: a visitor from outside.  curl localhost:31100  (Service type NodePort)
//
// Every number and output was captured on the course cluster on one run
// (Module 00 + Module 05's kitchen-nodeport.yaml). Your IPs and names will differ.
Explorer.lesson({
  id: "nodeport",
  title: "From your laptop into the cluster (NodePort)",
  level: "LESSON 2",
  minutes: 7,
  intro: `
    <p class="lead">Pods have IPs only the cluster understands. So how does a request from <i>outside</i>, from your laptop,
    reach a kitchen Pod? Through a door that every node opens on the same port: a <dfn data-g="nodeport">NodePort</dfn>.</p>
    <p>You'll follow <code>curl localhost:31100</code> from your laptop to a kitchen Pod on another node, and see the two
    tricks that make it work: <b>a new sender address</b> and <b>an envelope stamped "world"</b>.</p>`,
  frames: [
    { x: 30, y: 150, w: 1140, h: 560, title: "kind cluster · k8s-networking", kind: "cluster" },
    { x: 60, y: 240, w: 330, h: 360, title: "control-plane", sub: "eth0 172.18.0.4", kind: "node" },
    { x: 420, y: 240, w: 330, h: 360, title: "worker", sub: "eth0 172.18.0.2 · Pods 10.244.1.0/24", kind: "node" },
    { x: 780, y: 240, w: 360, h: 360, title: "worker2", sub: "eth0 172.18.0.3 · Pods 10.244.2.0/24", kind: "node" },
  ],
  things: {
    laptop: { x: 120, y: 70, icon: "user", size: 46, label: "your laptop", sub: "curl localhost:31100" },
    dport:  { x: 380, y: 70, chip: true, label: "docker port 0.0.0.0:31100", sub: "kind's port mapping" },
    svcNP:  { x: 800, y: 72, icon: "svc", size: 40, virtual: true, label: "kitchen-nodeport", sub: "10.96.128.80 · :31100" },
    cpEth:  { x: 140, y: 545, chip: true, label: "eth0 :31100" },
    cpBpf:  { x: 225, y: 420, chip: true, cls: "ebpf", label: "Cilium eBPF", sub: "NodePort + SNAT" },
    cpHost: { x: 225, y: 330, chip: true, label: "cilium_host 10.244.0.49" },
    cpVx:   { x: 310, y: 545, chip: true, cls: "tunnel", label: "cilium_vxlan" },
    k1:     { x: 585, y: 330, icon: "pod", label: "kitchen-6z6c8", sub: "10.244.1.117" },
    wBpf:   { x: 585, y: 450, chip: true, cls: "ebpf", label: "Cilium eBPF" },
    wEth:   { x: 585, y: 545, chip: true, label: "eth0 172.18.0.2" },
    k2:     { x: 880, y: 330, icon: "pod", label: "kitchen-djjqt", sub: "10.244.2.159" },
    k3:     { x: 1040, y: 330, icon: "pod", label: "kitchen-jdlkg", sub: "10.244.2.57" },
    lxc2:   { x: 880, y: 410, chip: true, label: "lxc" },
    w2Bpf:  { x: 960, y: 470, chip: true, cls: "ebpf", label: "Cilium eBPF" },
    w2Vx:   { x: 860, y: 545, chip: true, cls: "tunnel", label: "cilium_vxlan" },
    w2Eth:  { x: 1050, y: 545, chip: true, label: "eth0 172.18.0.3" },
    bridge: { x: 600, y: 665, chip: true, label: "kind bridge · 172.18.0.0/16 · gateway 172.18.0.1" },
  },
  edges: [
    ["laptop", "dport"], ["dport", "cpEth", { via: [[380, 200], [140, 200]] }],
    ["cpEth", "cpBpf"], ["cpBpf", "cpHost"], ["cpBpf", "cpVx"],
    ["cpVx", "bridge", { via: [[310, 665]] }], ["bridge", "w2Eth", { via: [[1050, 665]] }], ["bridge", "wEth", { via: [[585, 665]] }],
    ["wEth", "wBpf"], ["wBpf", "k1"],
    ["w2Eth", "w2Vx", { via: [[1050, 590], [860, 590]] }], ["w2Vx", "w2Bpf"], ["w2Bpf", "lxc2"], ["lxc2", "k2"], ["w2Bpf", "k3"],
    ["svcNP", "k1", { dash: true }], ["svcNP", "k2", { dash: true }], ["svcNP", "k3", { dash: true }],
  ],
  glossary: {
    nodeport: ["NodePort", "A Service type that opens the same port (30000-32767) on every node. Traffic to any node's IP on that port reaches the Service's Pods."],
    hostport: ["port mapping", "kind's config forwards port 31100 on your laptop to the control-plane container, so localhost:31100 works on any OS."],
    snat: ["SNAT", "Source NAT: rewriting the packet's sender address. The kitchen sees the node's address, so its reply comes back through that node."],
    world: ["identity 2 (world)", "Cilium's reserved identity for anything outside the cluster. Policies can allow or deny 'world' like any label."],
    vxlan: ["VXLAN", "Wrapping a packet inside a UDP packet (port 8472) so it can cross a network that doesn't know Pod IPs."],
    etp: ["externalTrafficPolicy", "Cluster (default): any node forwards to any Pod, with SNAT. Local: a node only uses its own Pods and keeps the real client IP."],
    cilium_host: ["cilium_host", "An interface Cilium creates on every node. NodePort traffic leaves with its IP as the new source."],
  },
  steps: [
    {
      title: "A visitor from outside",
      lead: "Your laptop is not part of the cluster. It can't reach Pod IPs.",
      focus: [20, 20, 960, 600],
      hl: ["laptop", "dport"],
      cmd: ["curl localhost:31100"],
      body: `<p>Pod IPs like 10.244.2.159 only mean something inside the cluster. Your laptop needs an address it can reach: a node's IP, or here
        simply <code>localhost</code>, which kind's <dfn data-g="hostport">port mapping</dfn> forwards into the control-plane container.</p>`,
      real: [
        { kind: "TERMINAL", title: "kind forwards 31100 from your laptop to the control-plane", cmd: "docker port k8s-networking-control-plane",
          out: "6443/tcp -> 127.0.0.1:44475\n31100/tcp -> 0.0.0.0:31100\n31211/tcp -> 0.0.0.0:31211\n31443/tcp -> 0.0.0.0:31443",
          rows: [["31100/tcp", "Module 05's NodePort."], ["31211, 31443", "Module 10's front door (HTTP and HTTPS)."], ["6443", "The Kubernetes API, for kubectl."]] },
      ],
      go: { href: "/00-setup/", text: "Module 00: where the port mapping comes from" },
    },
    {
      title: "Into the node on port 31100",
      lead: "The packet arrives at the control-plane's eth0, from Docker's gateway.",
      focus: [20, 20, 760, 640],
      hl: ["laptop", "dport", "cpEth"],
      path: ["laptop", "dport", "cpEth"],
      tag: "SYN → 172.18.0.4:31100",
      body: `<p>Docker hands the connection to the control-plane container's <code>eth0</code>. On the wire, the sender is
        <b>172.18.0.1</b>, Docker's bridge gateway (your laptop's side of the kind network).</p>
        <p>Nothing in this node listens on 31100 the way a web server would. Cilium catches it first.</p>`,
      real: [
        { kind: "TCPDUMP", title: "The visitor's first packet on the control-plane's eth0", cmd: "kubectl debug node/k8s-networking-control-plane --profile=sysadmin --image=nicolaka/netshoot -- tcpdump -nni eth0 'tcp port 31100 or udp port 8472'",
          out: "16:56:47.831731 IP 172.18.0.1.58104 > 172.18.0.4.31100: Flags [S], seq 2982576515, win 64240, options [mss 1460,...]",
          rows: [["172.18.0.1", "Docker's gateway: your laptop, as the kind network sees it."], ["172.18.0.4.31100", "The control-plane node, on the NodePort."], ["[S]", "SYN: the first packet of a TCP connection."]] },
      ],
    },
    {
      title: "Every node is a door",
      lead: "A NodePort opens port 31100 on every node, for the same Service.",
      focus: [20, 20, 1160, 640],
      hl: ["cpEth", "cpBpf", "svcNP", "k1", "k2", "k3"],
      path: ["cpEth", "cpBpf"],
      tag: ":31100 → kitchen-nodeport",
      cmd: ["kubectl get svc kitchen-nodeport"],
      out: ["NAME               TYPE       CLUSTER-IP     PORT(S)", "kitchen-nodeport   NodePort   10.96.128.80   80:31100/TCP"],
      body: `<p>A <dfn data-g="nodeport">NodePort</dfn> Service is a ClusterIP Service plus one promise: <i>every</i> node answers on port 31100.
        You could knock on worker or worker2 just as well. The control-plane is simply the node kind maps to your laptop.</p>
        <p>Cilium's eBPF program on <code>eth0</code> recognises port 31100 and looks up the Service's three kitchen Pods.</p>`,
      real: [
        { kind: "CILIUM", title: "Cilium's table: port 31100 on any address, three backends", cmd: "kubectl -n kube-system exec <cilium agent on control-plane> -- cilium-dbg service list",
          out: "ID   Frontend              Service Type   Backend\n9    0.0.0.0:31100/TCP     NodePort       1 => 10.244.1.117:80/TCP (active)\n                                           2 => 10.244.2.57:80/TCP (active)\n                                           3 => 10.244.2.159:80/TCP (active)\n11   10.96.128.80:80/TCP   ClusterIP      1 => 10.244.1.117:80/TCP (active)",
          rows: [["0.0.0.0:31100", "Any address of this node, port 31100."], ["10.96.128.80:80", "The same Service from inside the cluster."]] },
      ],
      remember: "A NodePort is a door on every node, on the same port, to the same Service.",
      go: { href: "/05-services/", text: "Module 05: Services, NodePort included" },
    },
    {
      title: "Pick a Pod, and change the sender",
      lead: "The chosen kitchen is on worker2. The packet gets a new return address.",
      focus: [20, 230, 760, 440],
      hl: ["cpBpf", "cpHost", "k2"],
      path: ["cpBpf", "cpHost"],
      tag: "src 172.18.0.1 → 10.244.0.49",
      body: `<p>Cilium picks <b>kitchen-djjqt</b> (10.244.2.159) on worker2. Then it does something ClusterIP traffic never needed:
        <dfn data-g="snat">SNAT</dfn>. It replaces the sender, 172.18.0.1, with this node's <dfn data-g="cilium_host">cilium_host</dfn>
        address, <b>10.244.0.49</b>.</p>
        <p>Why? So the kitchen's reply comes back <i>through this node</i>, which remembers the swap and can undo it on the way out. Without it, the
        reply would try to go straight to 172.18.0.1 from worker2, and your laptop would drop an answer to a question it never asked that node.</p>`,
      real: [
        { kind: "APP", title: "Who the kitchen thinks is calling", cmd: "curl localhost:31100   # the kitchen echoes what it sees, 4 tries",
          out: "Hostname: kitchen-59dcddf65b-6z6c8\nRemoteAddr: 10.244.0.49:46726\n--\nHostname: kitchen-59dcddf65b-djjqt\nRemoteAddr: 10.244.0.49:46748",
          rows: [["RemoteAddr 10.244.0.49", "Not your laptop: the control-plane's cilium_host, after SNAT."], ["Hostname changes", "Each new connection may get a different kitchen Pod."]] },
        { kind: "TERMINAL", title: "10.244.0.49 belongs to the control-plane", cmd: "docker exec k8s-networking-control-plane ip -br addr show cilium_host",
          out: "cilium_host@cilium_net UP             10.244.0.49/32" },
      ],
      remember: "NodePort traffic is SNATed by default: the Pod sees the node, not the visitor.",
    },
    {
      title: "Into the tunnel, stamped 'world'",
      lead: "The envelope's VNI says where the packet came from: outside.",
      focus: [20, 380, 1160, 330],
      hl: ["cpBpf", "cpVx", "bridge", "w2Eth"],
      path: ["cpBpf", "cpVx", "bridge", "w2Eth"],
      tag: "VXLAN · vni 2",
      body: `<p>worker2 is another machine, so the packet travels in a <dfn data-g="vxlan">VXLAN</dfn> envelope: 172.18.0.4 → 172.18.0.3, UDP 8472.</p>
        <p>In Lesson 1 the VNI was the sending Pod's identity. Here it's <b>2</b>: Cilium's reserved <dfn data-g="world">identity for "world"</dfn>.
        The receiving node knows straight away that this came from outside the cluster.</p>`,
      real: [
        { kind: "TCPDUMP", title: "The forwarded SYN leaves in an envelope", cmd: "(same capture on the control-plane's eth0)",
          out: "16:56:47.831731 IP 172.18.0.1.58104 > 172.18.0.4.31100: Flags [S], seq 2982576515 ...\n16:56:47.831794 IP 172.18.0.4.52612 > 172.18.0.3.8472: VXLAN, flags [I] (0x08), vni 2",
          rows: [["63 µs later", "The SYN arrives and is already on its way to worker2."], ["vni 2", "Identity 2: world."]] },
        { kind: "CILIUM", title: "Identity 2", cmd: "kubectl -n kube-system exec <cilium agent> -- cilium-dbg identity get 2",
          out: "ID   LABELS\n2    reserved:world" },
      ],
      go: { href: "/03-pod-to-pod/", text: "Module 03: the VXLAN envelope" },
    },
    {
      title: "Delivered on worker2",
      lead: "worker2 unwraps it and hands it to the kitchen.",
      focus: [760, 230, 420, 470],
      hl: ["w2Eth", "w2Vx", "w2Bpf", "lxc2", "k2"],
      path: ["w2Eth", "w2Vx", "w2Bpf", "lxc2", "k2"],
      tag: "from 10.244.0.49 (world)",
      body: `<p>worker2 removes the envelope, sees identity <b>world</b>, checks the kitchen's rules (none block it yet), and delivers the packet to
        kitchen-djjqt.</p>`,
      real: [
        { kind: "RADAR", title: "Radar: visitors from outside, as 'Internet' (a later run of the same scene, last 1 minute)", cmd: "./scripts/visual-lab.sh up   # then Live Traffic, focus default/kitchen, 1 minute", img: "radar/l2-traffic.png",
          rows: [["Internet · Inbound traffic", "Radar's name for identity 2 (world): curl localhost:31100 from the laptop."], ["868 connections", "Every visitor in the last minute, all landing on kitchen Pods."], ["flow table: world → kitchen-…", "Hubble's view: source world, TCP:80, Forwarded."]] },
        { kind: "HUBBLE", title: "Hubble on both nodes: from 'world', through the tunnel, into the Pod", cmd: "hubble observe --to-label app=kitchen --print-node-name",
          out: "[k8s-networking-control-plane]: 10.244.0.49:58156 (world) -> default/kitchen-59dcddf65b-djjqt:80 (ID:54615) to-overlay FORWARDED (TCP Flags: ACK, PSH)\n[k8s-networking-worker2]: 10.244.0.49:58156 (world) -> default/kitchen-59dcddf65b-djjqt:80 (ID:54615) to-endpoint FORWARDED (TCP Flags: ACK, PSH)",
          rows: [["(world)", "Hubble's name for identity 2."], ["to-overlay / to-endpoint", "Into the tunnel on the control-plane, into the Pod on worker2."]] },
      ],
    },
    {
      title: "The answer goes back the same way",
      lead: "Back through the control-plane, which undoes its swap.",
      focus: [20, 20, 1160, 690],
      hl: ["k2", "lxc2", "w2Bpf", "w2Vx", "w2Eth", "bridge", "cpVx", "cpBpf", "cpEth", "dport", "laptop"],
      path: ["k2", "lxc2", "w2Bpf", "w2Vx", "w2Eth", "bridge", "cpVx", "cpBpf", "cpEth", "dport", "laptop"],
      tag: "SYN-ACK · vni 54615",
      tone: "ok",
      body: `<p>The kitchen answers 10.244.0.49. worker2 sends that back to the control-plane in an envelope stamped with the kitchen's identity,
        <b>54615</b>. The control-plane reverses the SNAT, so the reply leaves <code>eth0</code> as 172.18.0.4:31100 → 172.18.0.1, exactly the
        conversation your laptop started.</p>`,
      real: [
        { kind: "TCPDUMP", title: "The handshake completes, through the tunnel and back", cmd: "(same capture on the control-plane's eth0)",
          out: "16:56:47.831957 IP 172.18.0.3.50362 > 172.18.0.4.8472: VXLAN, flags [I] (0x08), vni 54615\n16:56:47.831983 IP 172.18.0.4.31100 > 172.18.0.1.58104: Flags [S.], seq 628363095, ack 2982576516 ...\n16:56:47.831999 IP 172.18.0.1.58104 > 172.18.0.4.31100: Flags [.], ack 1 ...",
          rows: [["vni 54615", "The kitchen's identity on the way back."], ["[S.]", "SYN-ACK to your laptop, 0.25 ms after its SYN."]] },
      ],
      remember: "In through any node, SNAT, tunnel, Pod; and back through the same node.",
    },
    {
      title: "Want the visitor's real IP? There's a catch",
      lead: "externalTrafficPolicy: Local keeps the real IP, but only nodes with a Pod answer.",
      focus: [20, 20, 1160, 690],
      hl: ["cpEth", "cpBpf", "k1", "k2", "k3"],
      path: ["laptop", "dport", "cpEth", "cpBpf"],
      tag: "no kitchen on this node",
      tone: "bad",
      cmd: ["kubectl patch svc kitchen-nodeport -p '{\"spec\":{\"externalTrafficPolicy\":\"Local\"}}'", "curl -m 4 -o /dev/null -w 'http %{http_code}' localhost:31100; echo \" exit $?\""],
      out: ["http 000 exit 56"],
      body: `<p>SNAT hides the visitor. Set <dfn data-g="etp">externalTrafficPolicy</dfn> to <code>Local</code> and Cilium skips SNAT, so Pods see the
        real client IP. The price: a node only forwards to Pods <i>on itself</i>.</p>
        <p>The control-plane runs no kitchen Pod, so with <code>Local</code> it has nobody to send your request to. That's what happens on this cluster:</p>`,
      real: [
        { kind: "TERMINAL", title: "Local on a node without the app", cmd: "kubectl patch svc kitchen-nodeport -p '{\"spec\":{\"externalTrafficPolicy\":\"Local\"}}'; curl -m 4 -o /dev/null -w 'http %{http_code}' localhost:31100; echo \" exit $?\"",
          out: "local: http 000, exit 56\n\n# and back to Cluster:\nback to Cluster: 200",
          rows: [["exit 56", "The connection was reset: this node has no local kitchen Pod."], ["200 with Cluster", "Any node forwards to any Pod again (with SNAT)."]] },
      ],
      why: `In the cloud, a load balancer health-checks every node and only sends traffic to nodes that have the app's Pods, so <code>Local</code> works
        well there and keeps client IPs for logs and rate limits. Module 05 shows both modes side by side.`,
      go: { href: "/05-services/", text: "Module 05: Cluster vs Local, hands on" },
    },
  ],
  end: {
    title: "You let a visitor in",
    html: `<ol>
      <li><b>Outside can't reach Pod IPs.</b> It reaches a node: here localhost:31100, mapped by kind.</li>
      <li><b>A NodePort opens the same port on every node</b> for one Service.</li>
      <li><b>Cilium's eBPF on eth0 picks a Pod</b>, maybe on another node.</li>
      <li><b>SNAT replaces the sender</b> with the node's address, so the reply comes back through it.</li>
      <li><b>The envelope is stamped "world"</b> (identity 2), so policies can tell outside traffic apart.</li>
      <li><b>externalTrafficPolicy: Local</b> keeps the real IP, but only nodes with the app's Pods can answer.</li></ol>
      <p>A <b>LoadBalancer</b> Service is this, plus an external IP in front (Cilium gives it one in Module 05).
      Next: many apps behind <b>one</b> door, in the Ingress lesson.</p>`,
    cmd: ["curl localhost:31100   # now you know every hop"],
  },
});
