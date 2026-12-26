// Lesson: the head chef and the recipe cards.  Cilium's agent, identities, and what survives without it (Module 14).
//
// Every output was captured on the course cluster on one run, except where a
// card's title says otherwise. Your names and numbers will differ.
Explorer.lesson({
  id: "cilium-deep",
  title: "Cilium deep dive: identities, the agent, the wire",
  level: "LESSON 12",
  minutes: 7,
  intro: `
    <p class="lead">Cilium's agent is the head chef: it writes the recipe cards (eBPF programs and maps, Lesson 10) and the kernel cooks from them.
    So what happens when the chef walks out mid-service?</p>
    <p>You'll see how labels become <dfn data-g="identity">identity</dfn> numbers, kill the agent while 150 pings are in flight, read a "secret"
    straight off the wire, and catch the <dfn data-g="socklb">socket load balancer</dfn> making a Service IP disappear before a packet exists.</p>`,
  frames: [
    { x: 30, y: 30, w: 1140, h: 690, title: "kind cluster k8s-networking · Cilium, VXLAN, kube-proxy-free", kind: "cluster" },
    { x: 60, y: 110, w: 520, h: 520, title: "k8s-networking-worker", sub: "172.18.0.4", kind: "node" },
    { x: 620, y: 110, w: 520, h: 520, title: "k8s-networking-worker2", sub: "172.18.0.2", kind: "node" },
  ],
  things: {
    podA:  { x: 170, y: 200, icon: "pod", size: 46, label: "pod-a", sub: "10.244.2.133 · identity 2327" },
    agent: { x: 440, y: 200, icon: "kubelet", size: 46, label: "Cilium agent", sub: "the head chef" },
    lxcA:  { x: 170, y: 330, chip: true, cls: "ebpf", label: "eBPF on lxc", sub: "programs + maps stay" },
    nodeP: { x: 440, y: 330, chip: true, label: "node process (curl)" },
    sock:  { x: 440, y: 420, chip: true, cls: "ebpf", label: "socket LB in connect()" },
    vx1:   { x: 300, y: 530, chip: true, cls: "tunnel", label: "VXLAN eth0", sub: "UDP 8472" },
    vx2:   { x: 900, y: 530, chip: true, cls: "tunnel", label: "VXLAN eth0" },
    podC:  { x: 900, y: 200, icon: "pod", size: 46, label: "pod-c", sub: "10.244.1.86 · identity 2546" },
    kit:   { x: 900, y: 360, icon: "pod", size: 46, label: "kitchen", sub: "3 Pods behind 10.96.12.21" },
  },
  edges: [
    ["podA", "lxcA"], ["agent", "lxcA", { dash: true }], ["lxcA", "vx1", { via: [[170, 530]] }], ["vx1", "vx2"], ["vx2", "podC", { via: [[1040, 530], [1040, 200]] }],
    ["nodeP", "sock"], ["sock", "vx1", { via: [[440, 530]] }], ["vx2", "kit"],
  ],
  glossary: {
    identity: ["identity", "A number Cilium gives each unique set of security labels. Every Pod with the same labels shares it; policies match identities, not IPs."],
    endpoint: ["endpoint", "Cilium's name for one Pod's network attachment: its cable, its programs, its policy map."],
    agent: ["Cilium agent", "The DaemonSet Pod on every node. It compiles and loads the eBPF programs and keeps the maps in sync with Kubernetes."],
    pinned: ["pinned", "eBPF programs and maps can be pinned in /sys/fs/bpf, so they live on in the kernel after the process that loaded them exits."],
    socklb: ["socket load balancer", "Cilium's eBPF hook on connect(): it swaps a Service IP for a backend Pod IP before the first packet is built."],
    wireguard: ["WireGuard", "A modern, fast encryption tunnel in the Linux kernel. Cilium can use it to encrypt all Pod traffic between nodes."],
  },
  steps: [
    {
      title: "Labels become numbers",
      lead: "Every unique set of labels gets an identity. Policy only ever sees the number.",
      focus: [20, 100, 1160, 300],
      hl: ["podA", "podC", "agent"],
      cmd: ["kubectl -n kube-system exec $CILIUM_W -c cilium-agent -- cilium-dbg identity list", "kubectl -n kube-system exec $CILIUM_W -c cilium-agent -- cilium-dbg endpoint list"],
      out: ["2327    k8s:app=pod-a", "2546    k8s:app=pod-c", "2608    k8s:app=kitchen", "28570   k8s:app=pizza-shop", "ENDPOINT   POLICY (ingress)   POLICY (egress)   IDENTITY   LABELS               IPv4           STATUS", "2          Disabled           Disabled          2608       k8s:app=kitchen      10.244.2.33    ready", "3272       Disabled           Disabled          2327       k8s:app=pod-a        10.244.2.133   ready"],
      body: `<p>The agent turns each unique label set into an <dfn data-g="identity">identity</dfn>: pod-a is <b>2327</b>, pod-c <b>2546</b>. All three kitchen
        Pods share <b>2608</b>, whichever node they're on.</p>
        <p>That's why a Cilium policy survives Pods being replaced (Lesson 7): the new Pod gets a new IP but the same labels, so the same identity.</p>`,
      real: [
        { kind: "CILIUM MONITOR", title: "The identities on a real drop (from Lesson 10's run)", cmd: "cilium-dbg monitor --type drop",
          out: "xx drop (Policy denied) flow 0x79a2903a to endpoint 393, ifindex 5, file bpf_lxc.c:2401, , identity 2546->54554: 10.244.1.86:36470 -> 10.244.2.137:80 tcp SYN",
          rows: [["identity 2546->54554", "pod-c's number to pod-b's. That pair is the whole decision."]] },
      ],
      go: { href: "/14-cilium-deep-dive/", text: "Module 14: Cilium deep dive" },
    },
    {
      title: "💥 Kill the agent mid-ping",
      lead: "150 pings, 5 a second. Two seconds in, the agent on pod-a's node is deleted.",
      focus: [20, 100, 1160, 560],
      hl: ["agent", "lxcA", "podA", "podC"],
      path: ["podA", "lxcA", "vx1", "vx2", "podC"],
      tag: "ping, while the chef is gone",
      tone: "ok",
      cmd: ["kubectl exec pod-a -- ping -i 0.2 -c 150 $POD_C | tail -3 &", "sleep 2", "kubectl -n kube-system delete pod $CILIUM_W", "kubectl -n kube-system rollout status ds/cilium", "wait"],
      out: ["agent before: cilium-jhdzg", "pod \"cilium-jhdzg\" deleted from kube-system namespace", "Waiting for daemon set \"cilium\" rollout to finish: 2 of 3 updated pods are available...", "daemon set \"cilium\" successfully rolled out", "--- 10.244.1.86 ping statistics ---", "150 packets transmitted, 150 received, 0% packet loss, time 30512ms", "agent after: cilium-cmzj6"],
      body: `<p><b>Zero loss.</b> The <dfn data-g="agent">agent</dfn> is gone for several seconds, yet every ping crosses the tunnel and comes back.</p>
        <p>The eBPF programs and maps aren't inside the agent process: they're in the kernel, <dfn data-g="pinned">pinned</dfn> in
        <code>/sys/fs/bpf</code>. While the agent is away, new Pods can't get networking and policy changes wait. When it returns, it reads the maps
        back and carries on.</p>`,
      remember: "Control plane down is not data plane down: the kernel keeps forwarding from the maps the agent left behind.",
    },
    {
      title: "Anyone on the wire can read it",
      lead: "pod-c serves a secret. tcpdump on the node finds it inside the VXLAN packet.",
      focus: [20, 100, 1160, 560],
      hl: ["vx1", "vx2", "podA", "podC"],
      path: ["podC", "vx2", "vx1", "lxcA", "podA"],
      tag: "the secret sauce is pineapple",
      tone: "bad",
      cmd: ["kubectl exec pod-c -- sh -c 'echo \"the secret sauce is pineapple\" > /usr/share/nginx/html/secret.txt'", "tcpdump -ni eth0 -A \"udp port 8472\" | grep -a -B3 -m1 pineapple &   # on the worker node", "kubectl exec pod-a -- curl -s $POD_C/secret.txt"],
      out: ["the secret sauce is pineapple", "E...*K..@............c!..p.......\t.....5...wH[....E..R&.@.@...", "..V", "....P..XA.bg.:....?.......", "...m..8.the secret sauce is pineapple"],
      body: `<p>VXLAN is an envelope, not a safe. The node's <code>eth0</code> carries the whole HTTP response in plain text, readable by anything that
        can capture on the path between nodes.</p>
        <p>The garbage before it is the outer IP, UDP and VXLAN headers and the inner TCP header, printed as text.</p>`,
      why: `<b>How the guide fixes it:</b> Module 14 Part 7 turns on <dfn data-g="wireguard">WireGuard</dfn>
        (<code>cilium upgrade --reuse-values --set encryption.enabled=true --set encryption.type=wireguard</code>). Packets then travel on
        <b>UDP 51871</b>, and the same grep finds 0 pineapples. <b>Not shown here:</b> the sandbox this lesson was captured in has no WireGuard
        support (the agents never became ready with it and <code>cilium_wg0</code> never appeared), so there's no capture of the encrypted side. Run it on
        your own machine: most kernels from 5.6 on have it.`,
    },
    {
      title: "The Service IP that never leaves",
      lead: "From a Pod, the socket opens to the Service. From the node, it opens straight to a Pod.",
      focus: [20, 100, 1160, 560],
      hl: ["nodeP", "sock", "kit"],
      path: ["nodeP", "sock", "vx1", "vx2", "kit"],
      tag: "connect(10.96.12.21) → 10.244.2.33",
      tone: "virtual",
      cmd: ["python3 01_who_connects.py 20 &   # Module 15's eBPF Snitch, on the worker node", "kubectl exec pod-a -- curl -s -o /dev/null $SVC                 # from a Pod", "docker exec k8s-networking-worker curl -s -o /dev/null $SVC     # from the node"],
      out: ["PROCESS              PID  FROM            -> TO                    KIND", "curl               15014  10.244.2.133    -> 10.96.12.21:80        🎯 service", "curl               15042  10.244.2.220    -> 10.244.2.33:80        📦 pod"],
      body: `<p>An eBPF tool watching every new TCP socket (Lesson 13) saw both curls to the kitchen Service, 10.96.12.21:</p>
        <ul><li><b>From pod-a</b>: the socket opens to the <b>Service</b> IP. The program on pod-a's lxc cable translates it later.</li>
        <li><b>From the node</b>: the socket already says <b>10.244.2.33</b>, a kitchen Pod.</li></ul>
        <p>That's the <dfn data-g="socklb">socket load balancer</dfn>, an eBPF hook inside <code>connect()</code>. The course turns it on for the host
        namespace only, so no tcpdump on the node will ever see that ClusterIP.</p>`,
      go: { href: "?lesson=ebpf-python", text: "Lesson 13: build that Snitch yourself" },
    },
    {
      title: "The operator's toolbox",
      lead: "The commands you reach for when Cilium misbehaves.",
      focus: [0, 0, 1200, 760],
      hl: ["agent"],
      body: `<table style="width:100%;border-collapse:collapse;font-size:15px">
        <tr><td style="padding:4px 6px"><code>cilium status</code></td><td>is every agent and the operator healthy?</td></tr>
        <tr><td style="padding:4px 6px"><code>cilium-dbg endpoint list</code></td><td>every Pod on this node, its identity and policy state</td></tr>
        <tr><td style="padding:4px 6px"><code>cilium-dbg identity list</code></td><td>labels → numbers</td></tr>
        <tr><td style="padding:4px 6px"><code>cilium-dbg bpf lb list</code></td><td>the Service map (Lesson 10)</td></tr>
        <tr><td style="padding:4px 6px"><code>cilium-dbg bpf ct list global</code></td><td>connection tracking</td></tr>
        <tr><td style="padding:4px 6px"><code>cilium-dbg monitor --type drop</code></td><td>every drop, with reason and source line</td></tr>
        <tr><td style="padding:4px 6px"><code>hubble observe --verdict DROPPED</code></td><td>the same, cluster-wide (Module 08)</td></tr></table>
        <p>Module 14 also switches the whole cluster from VXLAN to <b>native routing</b> live, so Pod IPs travel bare like Calico's (Lesson 11).</p>`,
    },
  ],
  end: {
    title: "You looked behind the head chef",
    html: `<ol>
      <li><b>Identities</b>: each label set gets a number; policies match numbers, not IPs.</li>
      <li><b>The agent can die</b> and traffic keeps flowing (150/150): programs and maps are pinned in the kernel.</li>
      <li><b>VXLAN isn't encryption</b>: a node's tcpdump reads Pod traffic. WireGuard fixes it (UDP 51871).</li>
      <li><b>The socket LB</b> swaps a Service IP for a Pod IP inside <code>connect()</code>, for node processes.</li></ol>
      <p>Hands on: <a href="/14-cilium-deep-dive/">Module 14</a>: Envoy, endpoints, conntrack, native routing and WireGuard.</p>`,
    cmd: ["cilium status"],
  },
});
