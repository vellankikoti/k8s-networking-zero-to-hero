// Lesson: the programs inside the kernel.  Where Cilium's eBPF runs, and what it remembers (Module 07).
//
// Every output was captured on the course cluster on one run (worker node,
// through the Cilium agent's own bpftool and cilium-dbg). Your IDs will differ.
Explorer.lesson({
  id: "ebpf",
  title: "The programs inside the kernel (eBPF)",
  level: "LESSON 10",
  minutes: 7,
  intro: `
    <p class="lead">Every lesson so far said "Cilium's eBPF program decides". Time to open the box. On each node, small programs are attached to
    every network cable, and they share memory called <dfn data-g="map">maps</dfn>: the Service table, connection tracking, the policy rules.</p>
    <p>You'll list the programs, look at one, read the maps, and catch a drop with the exact source line that made it. Then you'll write a
    one-line eBPF program yourself.</p>`,
  frames: [
    { x: 30, y: 30, w: 1140, h: 690, title: "worker node · 172.18.0.4 · the Linux kernel", kind: "cluster" },
    { x: 60, y: 120, w: 520, h: 330, title: "cables (network interfaces)", sub: "each with a program attached", kind: "node" },
    { x: 620, y: 120, w: 520, h: 330, title: "maps (shared kernel memory)", sub: "programs read them on every packet", kind: "node" },
  ],
  things: {
    podA:  { x: 90, y: 575, icon: "pod", size: 46, label: "pod-a", sub: "10.244.2.133" },
    podB:  { x: 240, y: 575, icon: "pod", size: 46, label: "pod-b", sub: "10.244.2.137" },
    lxcA:  { x: 200, y: 185, chip: true, cls: "ebpf", label: "lxc7915… (pod-a)", sub: "cil_from_container" },
    lxcB:  { x: 200, y: 270, chip: true, cls: "ebpf", label: "lxc… (pod-b)", sub: "cil_from_container" },
    vx:    { x: 450, y: 185, chip: true, cls: "ebpf", label: "cilium_vxlan", sub: "from/to_overlay" },
    eth0:  { x: 450, y: 270, chip: true, cls: "ebpf", label: "eth0", sub: "from/to_netdev" },
    host:  { x: 450, y: 355, chip: true, cls: "ebpf", label: "cilium_host", sub: "to/from_host" },
    lb:    { x: 760, y: 185, chip: true, label: "Service map", sub: "cilium_lb4_services_v2" },
    ct:    { x: 1010, y: 185, chip: true, label: "conntrack", sub: "ct map" },
    pol:   { x: 760, y: 310, chip: true, label: "pod-b's policy", sub: "cilium_policy_v3_00393" },
    ident: { x: 1010, y: 310, chip: true, label: "identities", sub: "labels → numbers" },
    agent: { x: 880, y: 575, icon: "kubelet", size: 46, label: "Cilium agent", sub: "writes the maps" },
    bpft:  { x: 600, y: 670, chip: true, label: "bpftrace (you)" },
  },
  edges: [
    ["podA", "lxcA", { via: [[90, 185]] }], ["podB", "lxcB", { via: [[240, 270]] }],
    ["agent", "lb", { dash: true, via: [[650, 575], [650, 185]] }], ["agent", "ct", { dash: true, via: [[1110, 575], [1110, 185]] }],
    ["agent", "pol", { dash: true }], ["agent", "ident", { dash: true }],
  ],
  glossary: {
    ebpf: ["eBPF", "Small programs the Linux kernel runs safely when events happen, like a packet arriving. They're checked by a verifier, then compiled to machine code."],
    map: ["map", "A key-value table in kernel memory, shared between eBPF programs and user space. Cilium's Services, connections and policies all live in maps."],
    tcx: ["tcx", "The modern hook for attaching eBPF programs to a network interface's traffic (ingress and egress)."],
    jit: ["JIT", "Just-in-time compilation: the kernel turns the checked eBPF bytecode into native machine code, so it runs at full speed."],
    revnat: ["RevNAT", "Reverse NAT: the id Cilium uses to turn a reply from a Pod back into the Service address the client asked for."],
    tracepoint: ["tracepoint", "A fixed hook in the kernel (like a TCP state change) where an eBPF program can run and record what happened."],
  },
  steps: [
    {
      title: "A program on every cable",
      lead: "bpftool lists what's attached to each interface on the node.",
      focus: [40, 100, 600, 380],
      hl: ["lxcA", "lxcB", "eth0", "vx", "host"],
      cmd: ["kubectl -n kube-system exec <cilium agent on worker> -c cilium-agent -- bpftool net show"],
      out: ["eth0(2) tcx/ingress cil_from_netdev prog_id 1033", "eth0(2) tcx/egress cil_to_netdev prog_id 1029", "cilium_host(4) tcx/ingress cil_to_host prog_id 1012", "cilium_vxlan(5) tcx/ingress cil_from_overlay prog_id 802", "cilium_vxlan(5) tcx/egress cil_to_overlay prog_id 806", "lxc791513719c75(19) tcx/ingress cil_from_container prog_id 1047"],
      body: `<p>Every packet in Lessons 1–8 passed through these. Cilium attaches its <dfn data-g="ebpf">eBPF</dfn> programs with <dfn data-g="tcx">tcx</dfn>:</p>
        <ul><li><b>Each Pod's lxc cable</b>: <code>cil_from_container</code>, for everything the Pod sends.</li>
        <li><b>eth0</b>: traffic entering and leaving the node.</li>
        <li><b>cilium_vxlan</b>: into and out of the tunnel.</li>
        <li><b>cilium_host</b>: traffic for the node itself.</li></ul>`,
      real: [
        { kind: "BPFTOOL", title: "Everything attached on the worker node", cmd: "bpftool net show",
          out: "eth0(2) tcx/ingress cil_from_netdev prog_id 1033 link_id 110\neth0(2) tcx/egress cil_to_netdev prog_id 1029 link_id 111\ncilium_net(3) tcx/ingress cil_to_host prog_id 1023 link_id 109\ncilium_host(4) tcx/ingress cil_to_host prog_id 1012 link_id 107\ncilium_host(4) tcx/egress cil_from_host prog_id 1006 link_id 108\ncilium_vxlan(5) tcx/ingress cil_from_overlay prog_id 802 link_id 96\ncilium_vxlan(5) tcx/egress cil_to_overlay prog_id 806 link_id 97\nlxc825eecc61400(7) tcx/ingress cil_from_container prog_id 850 link_id 116\nlxcba4d4b26e299(9) tcx/ingress cil_from_container prog_id 885 link_id 114\n...\nlxc_health(17) tcx/ingress cil_from_container prog_id 836 link_id 119\nlxc791513719c75(19) tcx/ingress cil_from_container prog_id 1047 link_id 138",
          rows: [["lxc791513719c75 … prog_id 1047", "pod-a's cable and its program (pod-a is endpoint 3272)."], ["one cil_from_container per lxc", "Every Pod gets its own copy, compiled for its endpoint."]] },
      ],
      go: { href: "/07-ebpf-mastery/", text: "Module 07: eBPF mastery" },
    },
    {
      title: "One program, up close",
      lead: "pod-a's guard: 939 bytes of machine code using five maps.",
      focus: [40, 100, 600, 560],
      hl: ["lxcA", "podA"],
      path: ["podA", "lxcA"],
      tag: "every packet pod-a sends",
      cmd: ["bpftool prog show id 1047"],
      out: ["1047: sched_cls  name cil_from_container  tag 2b8720cd44646609  gpl", "        loaded_at 2026-12-26T11:46:24+0000  uid 0", "        xlated 1392B  jited 939B  memlock 4096B  map_ids 523,524,522,519,76"],
      body: `<p>An eBPF program is real code. This one was checked by the kernel's verifier (it can't crash or loop forever), then compiled by the
        <dfn data-g="jit">JIT</dfn>: 1,392 bytes of eBPF bytecode became <b>939 bytes</b> of native machine code.</p>
        <p><code>map_ids</code> lists the five maps it reads and writes. The program has no memory of its own between packets: everything it knows
        lives in maps.</p>`,
    },
    {
      title: "The Service table is a map",
      lead: "One frontend, three backends: exactly what Lesson 1's step 4 used.",
      focus: [600, 100, 560, 380],
      hl: ["lb", "agent"],
      path: ["agent", "lb"],
      tag: "kitchen → 3 Pods",
      tone: "virtual",
      cmd: ["kubectl -n kube-system exec <cilium agent> -c cilium-agent -- cilium-dbg bpf lb list | grep 10.96.12.21:80"],
      out: ["10.96.12.21:80/TCP (2)      10.244.1.219:80/TCP (8) (2)", "10.96.12.21:80/TCP (1)      10.244.1.100:80/TCP (8) (1)", "10.96.12.21:80/TCP (0)      0.0.0.0:0 (8) (0) [ClusterIP, non-routable]", "10.96.12.21:80/TCP (3)      10.244.2.33:80/TCP (8) (3)"],
      body: `<p>The kitchen Service (10.96.12.21) is a row in <code>cilium_lb4_services_v2</code>, plus its backends: slot 0 is the frontend itself,
        slots 1–3 are the three kitchen Pods. The <b>(8)</b> is its <dfn data-g="revnat">RevNAT</dfn> id.</p>
        <p>The Cilium agent writes these rows when Kubernetes changes the Service's endpoints. The program on pod-a's cable only <i>reads</i> them.</p>`,
    },
    {
      title: "Connection tracking remembers the swap",
      lead: "One request, two entries: what pod-a asked for, and where it really went.",
      focus: [40, 100, 1120, 380],
      hl: ["lxcA", "ct"],
      path: ["lxcA", "ct"],
      tag: "SVC → OUT, RevNAT=8",
      cmd: ["kubectl exec pod-a -- curl -s -o /dev/null http://kitchen", "cilium-dbg bpf ct list global | grep 10.244.2.133 | grep ':80 '"],
      out: ["TCP OUT 10.244.2.133:55906 -> 10.244.1.219:80 expires=189 ... RevNAT=8", "TCP SVC 10.244.2.133:55906 -> 10.96.12.21:80 expires=189 ... RevNAT=8"],
      body: `<p>After one curl from pod-a, the conntrack map holds two entries for the same port 55906:</p>
        <ul><li><b>SVC</b>: pod-a → 10.96.12.21:80, the Service, what the app asked for;</li>
        <li><b>OUT</b>: pod-a → 10.244.1.219:80, the kitchen Pod it actually reached.</li></ul>
        <p>Both carry <b>RevNAT=8</b>, the kitchen Service's id: that's how the reply is turned back into "from 10.96.12.21" for pod-a.</p>`,
      real: [
        { kind: "CILIUM", title: "The full entries", cmd: "cilium-dbg bpf ct list global | grep 10.244.2.133 | grep ':80 '",
          out: "TCP OUT 10.244.2.133:55906 -> 10.244.1.219:80 expires=189 Packets=0 Bytes=0 RxFlagsSeen=0x1b LastRxReport=179 TxFlagsSeen=0x1b LastTxReport=179 Flags=0x0013 [ RxClosing TxClosing SeenNonSyn ] RevNAT=8\nTCP SVC 10.244.2.133:55906 -> 10.96.12.21:80 expires=189 Packets=0 Bytes=0 RxFlagsSeen=0x00 LastRxReport=0 TxFlagsSeen=0x1b LastTxReport=179 Flags=0x0013 [ RxClosing TxClosing SeenNonSyn ] RevNAT=8",
          rows: [["RxClosing TxClosing", "The connection finished (curl got its answer and closed)."], ["expires=189", "Seconds until the entry is cleaned up."]] },
      ],
      remember: "Cilium's eBPF keeps no state of its own: Services, connections and policies all live in maps.",
    },
    {
      title: "The policy map, and a drop with a line number",
      lead: "pod-b allows only app=pod-a. pod-c's SYN is dropped at bpf_lxc.c:2401.",
      focus: [40, 100, 1120, 560],
      hl: ["podB", "lxcB", "pol", "vx"],
      path: ["vx", "lxcB"],
      tag: "SYN from identity 2546",
      tone: "bad",
      cmd: ["kubectl apply -f 14-cilium-deep-dive/manifests/allow-a-to-b.yaml", "kubectl exec pod-c -- curl -s -m 4 -o /dev/null $POD_B; echo \"pod-c exit=$?\"", "kubectl exec pod-a -- curl -s -m 4 -o /dev/null -w 'pod-a %{http_code}\\n' $POD_B"],
      out: ["ciliumnetworkpolicy.cilium.io/allow-a-to-b created", "pod-c exit=28", "pod-a 200"],
      body: `<p>The policy <code>allow-a-to-b</code> becomes rows in pod-b's own policy map, <code>cilium_policy_v3_00393</code> (393 is pod-b's
        endpoint): allow <code>app=pod-a</code> on 80/TCP, and the node itself (<code>reserved:host</code>, for health checks).</p>
        <p>pod-c's SYN arrives through the tunnel, the program looks up pod-c's identity in that map, finds no row, and drops it. Cilium's monitor
        even names the source line of the program that did it.</p>`,
      real: [
        { kind: "RADAR", title: "Radar focused on pod-b: pod-a forwarded, pod-c dropped (a later run of the same policy, last 1 minute)", cmd: "./scripts/visual-lab.sh up   # then Live Traffic, focus default/pod-b, 1 minute", img: "radar/l10-traffic.png",
          rows: [["pod-a → pod-b (orange dashes)", "Forwarded: the policy row for app=pod-a matched. Orange is Radar's hot path, the busiest edge."], ["pod-c → pod-b (grey dashes)", "The Flows table below lists them as Dropped."], ["Source of the data", "Hubble, which reads the same drop events the eBPF program reported."]] },
        { kind: "CILIUM", title: "pod-b's policy map after the policy (endpoint 393)", cmd: "cilium-dbg bpf policy get 393",
          out: "POLICY   DIRECTION   LABELS (source:key[=value])     PORT/PROTO   PROXY PORT   AUTH TYPE   BYTES   PACKETS   PREFIX   COOKIE\nAllow    Ingress     reserved:host                    ANY          NONE         disabled    -       -         0        0\nAllow    Ingress     k8s:app=pod-a                    80/TCP       NONE         disabled    -       -         24       0\n                     k8s:io.cilium.k8s.namespace.labels.kubernetes.io/metadata.name=default\n                     k8s:io.cilium.k8s.policy.cluster=kind-k8s-networking\n                     k8s:io.cilium.k8s.policy.serviceaccount=default\n                     k8s:io.kubernetes.pod.namespace=default\nAllow    Egress      ANY                              ANY          NONE         disabled    -       -         0        0",
          rows: [["Allow Ingress k8s:app=pod-a 80/TCP", "The policy, compiled into one row for pod-a's labels."], ["reserved:host", "The node itself, so the kubelet's health checks still work."], ["no row for app=pod-c", "So pod-c's SYN finds nothing and is dropped."]] },
        { kind: "CILIUM MONITOR", title: "The drop, as the eBPF program reported it", cmd: "cilium-dbg monitor --type drop",
          out: "xx drop (Policy denied) flow 0x79a2903a to endpoint 393, ifindex 5, file bpf_lxc.c:2401, , identity 2546->54554: 10.244.1.86:36470 -> 10.244.2.137:80 tcp SYN\nxx drop (Policy denied) flow 0x13cb3841 to endpoint 393, ifindex 5, file bpf_lxc.c:2401, , identity 2546->54554: 10.244.1.86:36470 -> 10.244.2.137:80 tcp SYN",
          rows: [["to endpoint 393", "pod-b."], ["ifindex 5", "cilium_vxlan: the SYN came out of the tunnel."], ["file bpf_lxc.c:2401", "The line in Cilium's eBPF source that dropped it."], ["identity 2546->54554", "pod-c's identity to pod-b's."]] },
      ],
      go: { href: "?lesson=network-policy", text: "Lesson 3: policies from the outside" },
    },
    {
      title: "Write your own eBPF program",
      lead: "One line of bpftrace: count TCP connection changes per program for 3 seconds.",
      focus: [40, 400, 1120, 340],
      hl: ["bpft", "podA"],
      path: ["bpft", "podA"],
      tag: "tracepoint:sock:inet_sock_set_state",
      tone: "virtual",
      cmd: ["kubectl apply -f 15-ebpf-python/labs/bpftrace-pod.yaml", "kubectl -n kube-system exec -i ebpf-py -- bpftrace -e 'tracepoint:sock:inet_sock_set_state { @[comm]=count(); } interval:s:3 { exit(); }'"],
      out: ["@[kube-scheduler]: 11", "@[whoami]: 12", "@[curl]: 18", "@[coredns]: 70", "@[kubelet]: 167"],
      body: `<p><code>bpftrace</code> compiles that line into an eBPF program, attaches it to a kernel <dfn data-g="tracepoint">tracepoint</dfn> that fires on
        every TCP state change, counts by process name in a map, and prints the map after 3 seconds.</p>
        <p>It sees processes in every Pod and every node at once: kind's three "machines" share one Linux kernel. That's eBPF's superpower and
        why it needs root.</p>`,
      why: `<b>Why eBPF instead of a kernel module?</b> A kernel module can crash the whole machine. eBPF programs are checked by the verifier before
        they load: bounded loops, valid memory access, no crashes. That's why Cilium can load and replace programs on a running node, as you'll see in
        Lesson 12 when the agent is killed and traffic keeps flowing.`,
      go: { href: "?lesson=ebpf-python", text: "Lesson 13: build eBPF tools with Python" },
    },
  ],
  end: {
    title: "You looked inside the kernel",
    html: `<ol>
      <li><b>Cilium attaches eBPF programs</b> to every lxc cable, eth0, cilium_vxlan and cilium_host.</li>
      <li><b>A program is checked, then compiled</b> to native code (939 bytes for pod-a's guard).</li>
      <li><b>Maps hold the state</b>: Services and backends, connection tracking (with RevNAT), per-endpoint policy.</li>
      <li><b>The agent writes maps; programs read them</b> on every packet.</li>
      <li><b>Drops can be traced</b> to the exact line of Cilium's eBPF source.</li>
      <li><b>You can write your own</b> with one line of bpftrace.</li></ol>
      <p>Hands on: <a href="/07-ebpf-mastery/">Module 07</a> (bpftrace, XDP, the verifier) and <a href="/14-cilium-deep-dive/">Module 14</a>.</p>`,
    cmd: ["kubectl -n kube-system exec <cilium agent> -c cilium-agent -- bpftool net show"],
  },
});
