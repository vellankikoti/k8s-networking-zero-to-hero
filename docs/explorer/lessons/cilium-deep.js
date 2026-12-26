// Lesson: the head chef and the recipe cards.  Cilium's agent, identities, and what survives without it (Module 14).
//
// Every output was captured on the course cluster on one run, except the
// WireGuard step: the capture sandbox has no WireGuard, so that step was
// captured on a GitHub Actions runner (it says so). Your names and numbers will differ.
Explorer.lesson({
  id: "cilium-deep",
  title: "Cilium deep dive: identities, the agent, the wire",
  level: "LESSON 12",
  minutes: 7,
  intro: `
    <p class="lead">Cilium's agent is the head chef: it writes the recipe cards (eBPF programs and maps, Lesson 10) and the kernel cooks from them.
    So what happens when the chef walks out mid-service?</p>
    <p>You'll see how labels become <dfn data-g="identity">identity</dfn> numbers, kill the agent while 150 pings are in flight, read a "secret"
    straight off the wire, lock it with WireGuard, and catch the <dfn data-g="socklb">socket load balancer</dfn> making a Service IP disappear before a packet exists.</p>`,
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
      real: [
        { kind: "RADAR", title: "Radar focused on pod-a during an agent kill: every flow forwarded (a later run, last 1 minute)", cmd: "./scripts/visual-lab.sh up   # then Live Traffic, focus default/pod-a, 1 minute", img: "radar/l12-traffic.png",
          rows: [["pod-a → pod-c, all Forwarded", "pod-a curled pod-c every half second while cilium-9mj9h was deleted and replaced by cilium-mskvh: 93 of 93 curls and 150 of 150 pings got through."], ["no Dropped rows", "Nothing was lost while the agent was gone."]] },
      ],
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
    },
    {
      title: "Turn on WireGuard: 0 pineapples",
      lead: "One setting. The same secret now crosses the wire as random bytes on UDP 51871.",
      focus: [20, 100, 1160, 560],
      hl: ["vx1", "vx2", "podA", "podC"],
      path: ["podC", "vx2", "vx1", "lxcA", "podA"],
      tag: "encrypted, UDP 51871",
      tone: "ok",
      cmd: ["cilium upgrade --version 1.20.3 --reuse-values --set encryption.enabled=true --set encryption.type=wireguard", "kubectl -n kube-system rollout restart ds/cilium && kubectl -n kube-system rollout status ds/cilium", "tcpdump -ni eth0 -c 4 'udp port 51871' &   # on the worker node", "kubectl exec pod-a -- curl -s -o /dev/null $POD_C/secret.txt", "tcpdump -ni eth0 -A | grep -a pineapple | wc -l &", "kubectl exec pod-a -- curl -s $POD_C/secret.txt"],
      out: ["daemon set \"cilium\" successfully rolled out", "12:46:49.225260 IP 172.18.0.4.51871 > 172.18.0.2.51871: UDP, length 192", "12:46:49.225314 IP 172.18.0.4.51871 > 172.18.0.2.51871: UDP, length 192", "12:46:49.225945 IP 172.18.0.2.51871 > 172.18.0.4.51871: UDP, length 240", "12:46:49.225978 IP 172.18.0.2.51871 > 172.18.0.4.51871: UDP, length 288", "the secret sauce is pineapple", "0"],
      body: `<p><b>Captured on a GitHub Actions runner</b> (kernel 7.0.0-1024-azure), on the same course cluster built the same way: the sandbox
        used for the other steps has no <dfn data-g="wireguard">WireGuard</dfn>. There pod-a was 10.244.1.104 and pod-c 10.244.2.50.</p>
        <p>After one <code>cilium upgrade</code> and an agent restart, traffic between nodes leaves as <b>UDP 51871</b>, Cilium's WireGuard port. pod-a
        still gets its secret, but the same grep on <code>eth0</code> finds <b>0</b> pineapples. Neither app changed.</p>`,
      real: [
        { kind: "CILIUM", title: "WireGuard is on (GitHub runner)", cmd: "kubectl -n kube-system exec $CILIUM_W -c cilium-agent -- cilium-dbg encrypt status; docker exec k8s-networking-worker ip -br link show cilium_wg0",
          out: "Encryption: Wireguard\nInterface: cilium_wg0\n\tPublic key: zh7+d26TJmBTOP+tJ/t7dJvpV/1bQLVg4fxT85+foUY=\n\tNumber of peers: 2\ncilium_wg0       UNKNOWN        <POINTOPOINT,NOARP,UP,LOWER_UP>",
          rows: [["cilium_wg0", "A new interface on every node: the WireGuard tunnel."], ["Number of peers: 2", "The two other nodes in the cluster."]] },
        { kind: "KUBECTL", title: "Where the other nodes find that key (GitHub runner)", cmd: "kubectl get ciliumnode k8s-networking-worker -o yaml | grep wg-pub-key",
          out: "    network.cilium.io/wg-pub-key: zh7+d26TJmBTOP+tJ/t7dJvpV/1bQLVg4fxT85+foUY=",
          rows: [["network.cilium.io/wg-pub-key", "Each agent publishes its public key on its CiliumNode. Peers configure themselves from those: no certificates to manage."]] },
        { kind: "TCPDUMP", title: "One encrypted packet, byte by byte (GitHub runner)", cmd: "tcpdump -ni eth0 -c 1 -X 'udp port 51871 and greater 300'",
          out: "12:46:56.320704 IP 172.18.0.2.51871 > 172.18.0.4.51871: UDP, length 288\n\t0x0000:  4500 013c 61a7 0000 4011 bfdf ac12 0002  E..<a...@.......\n\t0x0010:  ac12 0004 ca9f ca9f 0128 5964 0400 0000  .........(Yd....\n\t0x0020:  df5f e95f b000 0000 0000 0000 f377 5d4d  ._._.........w]M\n\t0x0030:  ae43 9f93 f8e2 79cf eee6 e3df d752 6973  .C....y......Ris\n\t0x0040:  2b94 3184 8ff5 3a3b bb13 2f1e c275 5637  +.1...:;../..uV7\n\t0x0050:  d832 1b7d 2080 7c4c 2c16 9e86 1f2e 36db  .2.}..|L,.....6.\n\t...\n\t0x0120:  1d19 c132 9008 94ae 2cfa f19f 50e1 6e86  ...2....,...P.n.\n\t0x0130:  d72a 0a64 2025 8721 f199 4c87            .*.d.%.!..L.",
          rows: [["ac12 0002 → ac12 0004", "Outer IPs: node 172.18.0.2 to node 172.18.0.4."], ["ca9f ca9f", "Ports 51871 → 51871."], ["0400 0000", "WireGuard message type 4: encrypted data."], ["the rest", "Ciphertext. Pod IPs, HTTP and the secret are all inside, unreadable."]] },
      ],
      remember: "VXLAN is an envelope; WireGuard is a locked envelope. One Cilium setting, no app changes.",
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
      <li><b>VXLAN isn't encryption</b>: a node's tcpdump reads Pod traffic. With WireGuard on, the same capture finds 0 secrets (UDP 51871).</li>
      <li><b>The socket LB</b> swaps a Service IP for a Pod IP inside <code>connect()</code>, for node processes.</li></ol>
      <p>Hands on: <a href="/14-cilium-deep-dive/">Module 14</a>: Envoy, endpoints, conntrack, native routing and WireGuard.</p>`,
    cmd: ["cilium status"],
  },
});
