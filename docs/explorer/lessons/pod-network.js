// Lesson: how a Pod gets its network.  kubectl run new-pod  →  Ready in 0.6 s
//
// Every number and output was captured on the course cluster on one run
// (Module 00 + Module 02). Your IPs, names and identity numbers will differ.
Explorer.lesson({
  id: "pod-network",
  title: "How a Pod gets its network (CNI)",
  level: "LESSON 5",
  minutes: 7,
  intro: `
    <p class="lead">You type <code>kubectl run new-pod</code>. <b>0.6 seconds</b> later the Pod has its own network namespace, an IP address,
    a virtual cable to its node, a security identity and an eBPF program guarding that cable.</p>
    <p>Who did all that? Five programs, each doing one small job and handing over to the next. This is the
    <dfn data-g="cni">CNI</dfn> flow, and every timestamp below is real.</p>`,
  frames: [
    { x: 30, y: 30, w: 330, h: 330, title: "control-plane", sub: "172.18.0.2", kind: "node" },
    { x: 390, y: 30, w: 780, h: 690, title: "worker · k8s-networking-worker", sub: "172.18.0.3 · Pods get 10.244.2.0/24", kind: "node" },
    { x: 420, y: 470, w: 330, h: 220, title: "new-pod's network namespace", sub: "held open by the pause container", kind: "cluster" },
  ],
  things: {
    you:     { x: 110, y: 450, icon: "user", size: 46, label: "you", sub: "kubectl run new-pod" },
    api:     { x: 110, y: 160, icon: "api", label: "API server" },
    sched:   { x: 270, y: 160, icon: "sched", label: "scheduler" },
    kubelet: { x: 500, y: 150, icon: "kubelet", label: "kubelet" },
    cri:     { x: 690, y: 150, chip: true, label: "containerd" },
    cni:     { x: 690, y: 260, chip: true, label: "cilium-cni", sub: "/opt/cni/bin" },
    agent:   { x: 960, y: 260, chip: true, cls: "ebpf", label: "Cilium agent" },
    ipam:    { x: 960, y: 150, chip: true, label: "IPAM 10.244.2.0/24" },
    pause:   { x: 500, y: 560, chip: true, label: "pause" },
    app:     { x: 650, y: 560, icon: "pod", size: 46, label: "nginx", sub: "the app container" },
    eth0:    { x: 585, y: 655, chip: true, label: "eth0 10.244.2.134" },
    lxc:     { x: 900, y: 655, chip: true, label: "lxcafe316bd8d29" },
    prog:    { x: 900, y: 560, chip: true, cls: "ebpf", label: "cil_from_container" },
    host:    { x: 900, y: 420, chip: true, label: "cilium_host 10.244.2.245" },
  },
  edges: [
    ["you", "api"], ["api", "sched", {}], ["api", "kubelet", { via: [[110, 90], [500, 90]] }],
    ["kubelet", "cri"], ["cri", "cni"], ["cni", "agent"], ["agent", "ipam"],
    ["cri", "pause", { via: [[600, 150], [600, 400], [500, 400]] }], ["pause", "eth0"], ["app", "eth0"],
    ["eth0", "lxc"], ["lxc", "prog"], ["prog", "host"], ["agent", "prog", { dash: true, via: [[1060, 260], [1060, 560]] }],
  ],
  glossary: {
    cni: ["CNI", "Container Network Interface: a tiny contract. The runtime runs a plugin binary with ADD and the plugin sets up the network."],
    sandbox: ["Pod sandbox", "The Pod's shared environment, above all its network namespace. Every container in the Pod joins it."],
    pause: ["pause container", "A container that does nothing but sleep, so the Pod's network namespace stays alive even when app containers restart."],
    netns: ["network namespace", "A private copy of the network stack: its own interfaces, IPs, routes and firewall rules."],
    ipam: ["IPAM", "IP address management: handing out addresses. Here each node owns a /24 and Cilium gives Pods addresses from it."],
    veth: ["veth pair", "A virtual cable with two ends. One end becomes the Pod's eth0, the other (lxc…) stays on the node."],
    identity: ["security identity", "A number for a set of labels. new-pod (run=new-pod) got 25545. Policies use identities, not IPs."],
    tcx: ["tcx", "The modern way to attach eBPF programs to a network interface. Cilium's program runs on every packet the Pod sends."],
  },
  steps: [
    {
      title: "You ask for a Pod",
      lead: "kubectl only writes a wish into the API server.",
      focus: [20, 20, 700, 560],
      hl: ["you", "api"],
      path: ["you", "api"],
      tag: "POST /api/v1/.../pods",
      cmd: ["kubectl run new-pod --image=nginx:alpine --overrides='{\"spec\":{\"nodeSelector\":{\"kubernetes.io/hostname\":\"k8s-networking-worker\"}}}'"],
      out: ["pod/new-pod created"],
      body: `<p>At <b>01:51:39.272</b> the API server stores a Pod object with no node and no IP. Nothing runs yet. Everything that follows is
        other programs <i>noticing</i> that wish and doing their part.</p>
        <p>(The <code>nodeSelector</code> pins it to <b>worker</b> so you can follow it. Normally the scheduler chooses freely.)</p>`,
    },
    {
      title: "The scheduler picks a machine",
      lead: "worker it is.",
      focus: [20, 20, 700, 400],
      hl: ["api", "sched"],
      path: ["api", "sched", "api"],
      tag: "nodeName: k8s-networking-worker",
      body: `<p>The scheduler watches for Pods without a node, picks one that fits, and writes its choice back to the API server.</p>`,
      real: [
        { kind: "EVENTS", title: "The Pod's events, in order", cmd: "kubectl get events --field-selector involvedObject.name=new-pod",
          out: "TIME                   REASON      FROM                MESSAGE\n2026-12-26T01:51:39Z   Scheduled   default-scheduler   Successfully assigned default/new-pod to k8s-networking-worker\n2026-12-26T01:51:39Z   Pulled      kubelet             Container image \"nginx:alpine\" already present on machine and can be accessed by the pod\n2026-12-26T01:51:39Z   Created     kubelet             Container created\n2026-12-26T01:51:39Z   Started     kubelet             Container started" },
      ],
    },
    {
      title: "The kubelet asks for a sandbox",
      lead: "Before any app runs, the Pod needs a network namespace to live in.",
      focus: [380, 20, 790, 700],
      hl: ["api", "kubelet", "cri", "pause"],
      path: ["api", "kubelet", "cri", "pause"],
      tag: "RunPodSandbox",
      body: `<p>The kubelet on worker sees a Pod assigned to it. It asks the container runtime, <b>containerd</b>, for a
        <dfn data-g="sandbox">Pod sandbox</dfn>. containerd creates a fresh <dfn data-g="netns">network namespace</dfn> and starts the
        <dfn data-g="pause">pause container</dfn> in it, whose only job is to keep that namespace alive.</p>
        <p>At this moment the namespace has only a loopback interface. No IP, no cable: that's the CNI's job.</p>`,
      real: [
        { kind: "CRICTL", title: "The sandbox, and its one app container", cmd: "docker exec k8s-networking-worker crictl pods --name new-pod; crictl ps --pod <sandbox id>",
          out: "POD ID          CREATED          STATE   NAME      NAMESPACE\nbb810c29024b8   10 seconds ago   Ready   new-pod   default\n\nCONTAINER       IMAGE           STATE     NAME\n84ba3e500dbb2   1ee6c31b82039   Running   new-pod",
          rows: [["POD ID bb810c29024b8", "The sandbox: the pause container and its namespace."], ["CONTAINER 84ba3e500dbb2", "nginx, joined into that namespace."]] },
        { kind: "TERMINAL", title: "One pause process per Pod on this node", cmd: "docker exec k8s-networking-worker sh -c 'ps -eo pid,comm | grep -w pause'",
          out: "   1528 pause\n   1578 pause\n   2780 pause" },
      ],
      go: { href: "/02-pod-networking/", text: "Module 02: the pause container" },
    },
    {
      title: "containerd calls the CNI plugin",
      lead: "A config file names the plugin; containerd runs it with ADD.",
      focus: [380, 20, 790, 400],
      hl: ["cri", "cni"],
      path: ["cri", "cni"],
      tag: "CNI ADD new-pod",
      body: `<p><dfn data-g="cni">CNI</dfn> is a tiny contract: the runtime reads <code>/etc/cni/net.d/</code>, finds which plugin to use, and runs
        that binary from <code>/opt/cni/bin/</code> with <code>ADD</code> and the namespace's path. Here the config says
        <code>"type": "cilium-cni"</code>.</p>
        <p>The plugin is a small program that hands the real work to the Cilium agent running on this node.</p>`,
      real: [
        { kind: "FILE", title: "The node's CNI config (Cilium wrote it when it started)", cmd: "docker exec k8s-networking-worker cat /etc/cni/net.d/05-cilium.conflist",
          out: "{\n  \"cniVersion\": \"1.0.0\",\n  \"name\": \"cilium\",\n  \"plugins\": [\n    {\n       \"type\": \"cilium-cni\",\n       \"enable-debug\": false,\n       \"log-file\": \"/var/run/cilium/cilium-cni.log\"\n    }\n  ]\n}" },
        { kind: "TERMINAL", title: "The plugin binaries on the node", cmd: "docker exec k8s-networking-worker ls /opt/cni/bin",
          out: "cilium-cni\nhost-local\nloopback\nportmap\nptp" },
      ],
      why: `<b>Why does a fresh kind cluster have NotReady nodes?</b> Module 00 creates kind with no CNI. Without a file in /etc/cni/net.d,
        containerd can't give any Pod a network, so the kubelet reports the node NotReady. Installing Cilium writes this file, and the nodes turn Ready.`,
      go: { href: "/00-setup/", text: "Module 00: no CNI, NotReady nodes" },
    },
    {
      title: "Cilium hands out an address",
      lead: "10.244.2.134, from this node's own slice of addresses.",
      focus: [380, 20, 790, 400],
      hl: ["cni", "agent", "ipam"],
      path: ["cni", "agent", "ipam"],
      tag: "IP? → 10.244.2.134",
      body: `<p>At <b>.648</b> the plugin asks the agent to create an endpoint. The agent's <dfn data-g="ipam">IPAM</dfn> picks a free address from
        <b>10.244.2.0/24</b>, the range Kubernetes gave this node: <b>10.244.2.134</b>.</p>
        <p>Because every node has its own range, two nodes can never hand out the same IP, and any node can tell which node owns an address just by
        looking at it. That's how Lesson 1's packet knew to take the tunnel.</p>`,
      real: [
        { kind: "CILIUM LOG", title: "The agent receives the request", cmd: "kubectl -n kube-system logs <cilium agent on worker> | grep new-pod",
          out: "01:51:39.647966 level=info msg=\"Create endpoint request\" addressing=\"&{IPv4:10.244.2.134 ... IPv4PoolName:default ...\"\n01:51:39.648119 level=info msg=\"New endpoint\" k8sPodName=default/new-pod ipv4=10.244.2.134 containerID=bb810c2902 endpointID=1237" },
        { kind: "CILIUM", title: "This node's address book", cmd: "kubectl -n kube-system exec <cilium agent on worker> -- cilium-dbg status --verbose",
          out: "IPAM:                   IPv4: 11/254 allocated from 10.244.2.0/24,\nAllocated addresses:\n  10.244.2.106 (kube-system/coredns-559f6c778d-gp4bc)\n  10.244.2.127 (kube-system/coredns-559f6c778d-c6dww)\n  10.244.2.134 (default/new-pod)" },
      ],
      remember: "Each node owns a slice of Pod IPs. A Pod's IP tells you its node.",
    },
    {
      title: "Lay the cable",
      lead: "A veth pair: one end becomes eth0 inside the Pod, the other stays on the node.",
      focus: [380, 380, 790, 340],
      hl: ["eth0", "lxc", "pause", "host"],
      path: ["eth0", "lxc", "prog", "host"],
      tag: "eth0@if25 ⇄ lxcafe316bd8d29@if24",
      body: `<p>Cilium creates a <dfn data-g="veth">veth pair</dfn>, moves one end into new-pod's namespace and names it <code>eth0</code> with
        <b>10.244.2.134/32</b>. The other end, <code>lxcafe316bd8d29</code>, stays on the node.</p>
        <p>Inside the Pod it adds one route: everything goes to <b>10.244.2.245</b>, the node's <code>cilium_host</code>. A /32 address
        means "I have no neighbours": every packet must go through the gateway, where Cilium can see it.</p>`,
      real: [
        { kind: "TERMINAL", title: "Inside new-pod: one interface, one route", cmd: "kubectl exec new-pod -- ip addr show eth0; kubectl exec new-pod -- ip route",
          out: "24: eth0@if25: <BROADCAST,MULTICAST,UP,LOWER_UP,M-DOWN> mtu 1500 qdisc noqueue state UP\n    inet 10.244.2.134/32 scope global eth0\ndefault via 10.244.2.245 dev eth0\n10.244.2.245 dev eth0 scope link",
          rows: [["24: eth0@if25", "Interface 24 in the Pod; its partner is interface 25 on the node."], ["/32", "A network of one: everything goes via the gateway."]] },
        { kind: "TERMINAL", title: "The node's end of the cable", cmd: "docker exec k8s-networking-worker ip -o link | grep '^25:'; ip -br addr show cilium_host",
          out: "25: lxcafe316bd8d29@if24\ncilium_host@cilium_net UP             10.244.2.245/32" },
      ],
      go: { href: "/01-linux-networking/", text: "Module 01: build a veth pair by hand" },
    },
    {
      title: "An identity and a guard",
      lead: "Labels become an identity; an eBPF program goes on the cable.",
      focus: [380, 220, 790, 500],
      hl: ["agent", "prog", "lxc"],
      path: ["agent", "prog", "lxc"],
      tag: "identity 25545 · cil_from_container",
      tone: "virtual",
      body: `<p>The agent turns new-pod's labels (<code>run=new-pod</code>) into a <dfn data-g="identity">security identity</dfn>: <b>25545</b>.
        Then it compiles the endpoint's eBPF program and attaches <code>cil_from_container</code> to <code>lxcafe316bd8d29</code> with
        <dfn data-g="tcx">tcx</dfn>. From now on, every packet new-pod sends passes through that program: policy, Service load balancing,
        routing, Hubble.</p>
        <p>From the CNI request at .648 to the program loaded at .735: <b>87 ms</b>.</p>`,
      real: [
        { kind: "RADAR", title: "Radar's topology: new-pod and the CiliumEndpoint Cilium created for it (a later run)", cmd: "./scripts/visual-lab.sh up   # then Topology \u2192 namespace default", img: "radar/l5-topology.png",
          rows: [["POD new-pod → CILIUMENDPOINT new-pod", "The endpoint is Cilium's record of the Pod: its IP, identity and the eBPF program on its cable."], ["every Pod has one", "pod-a, pod-b, pod-c, the shop and each kitchen Pod got the same treatment."]] },
        { kind: "CILIUM LOG", title: "Identity, program, done", cmd: "kubectl -n kube-system logs <cilium agent on worker> | grep endpointID=1237",
          out: "01:51:39.648211 msg=\"Resolving identity labels (blocking)\" k8sPodName=default/new-pod ipv4=10.244.2.134 endpointID=1237\n01:51:39.652177 msg=\"Waiting for endpoint to be generated\" identity=25545 k8sPodName=default/new-pod endpointID=1237\n01:51:39.734776 msg=\"Reloaded endpoint BPF program\" identity=25545 k8sPodName=default/new-pod endpointID=1237\n01:51:39.735084 msg=\"Successful endpoint creation\" identity=25545 k8sPodName=default/new-pod endpointID=1237" },
        { kind: "BPFTOOL", title: "The program on the new cable", cmd: "kubectl -n kube-system exec <cilium agent on worker> -- bpftool net show dev lxcafe316bd8d29",
          out: "xdp:\n\ntc:\nlxcafe316bd8d29(25) tcx/ingress cil_from_container prog_id 1100 link_id 146",
          rows: [["tcx/ingress", "Runs on packets arriving at the node's end, i.e. everything the Pod sends."], ["cil_from_container", "Cilium's program for traffic from a Pod."]] },
      ],
      go: { href: "/07-ebpf-mastery/", text: "Module 07: eBPF, the programs on the cable" },
    },
    {
      title: "Ready, 0.6 seconds later",
      lead: "The app starts in a namespace that is already wired.",
      focus: [20, 20, 1160, 700],
      hl: ["app", "eth0", "lxc", "prog", "agent"],
      cmd: ["kubectl wait --for=condition=Ready pod/new-pod", "kubectl get pod new-pod -o wide"],
      out: ["pod/new-pod condition met", "NAME      READY   STATUS    IP             NODE", "new-pod   1/1     Running   10.244.2.134   k8s-networking-worker"],
      body: `<p>CNI reports success, containerd starts nginx <i>inside the same namespace</i> (so nginx sees the same eth0 and IP), and the kubelet
        reports the Pod Ready at <b>.869</b>. Total: <b>0.6 seconds</b> from your Enter key.</p>`,
      real: [
        { kind: "CILIUM", title: "The new endpoint, as Cilium sees it", cmd: "kubectl -n kube-system exec <cilium agent on worker> -- cilium-dbg endpoint list | grep new-pod",
          out: "ENDPOINT   POLICY (ingress)   POLICY (egress)   IDENTITY   LABELS                 IPv4           STATUS\n1237       Disabled           Disabled          25545      k8s:run=new-pod ...    10.244.2.134   ready" },
      ],
      remember: "kubelet → containerd (sandbox) → CNI plugin → Cilium: IP, cable, route, identity, eBPF. Then the app starts.",
    },
  ],
  end: {
    title: "You watched a Pod get its network",
    html: `<ol>
      <li><b>The API server stores a wish</b>; the scheduler picks a node.</li>
      <li><b>The kubelet asks containerd for a sandbox</b>: a network namespace kept alive by the pause container.</li>
      <li><b>containerd runs the CNI plugin</b> named in /etc/cni/net.d (cilium-cni) with ADD.</li>
      <li><b>Cilium allocates an IP</b> from the node's own range (10.244.2.0/24).</li>
      <li><b>A veth pair</b> becomes eth0 inside and lxc… outside, with one route to cilium_host.</li>
      <li><b>Labels become an identity</b>, and an eBPF program is attached to the cable, in 87 ms.</li></ol>
      <p>Hands on: <a href="/02-pod-networking/">Module 02</a> walks every one of these steps on your own cluster.</p>`,
    cmd: ["kubectl delete pod new-pod"],
  },
});
