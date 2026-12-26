// Lesson: a doctor with an X-ray machine.  Five eBPF tools in Python (Module 15).
//
// Every output was captured on the course cluster on one run, with the labs
// running in cluster mode (ON_NODE → the ebpf-py Pod on the worker node).
Explorer.lesson({
  id: "ebpf-python",
  title: "Your own eBPF tools, in Python",
  level: "LESSON 13",
  minutes: 7,
  intro: `
    <p class="lead">You've used Hubble, Radar and tcpdump. Now build the X-ray machine yourself. Each of Module 15's tools is about 40 lines of Python
    around a few lines of eBPF, hooked to one kernel event: a TCP state change, a retransmit, a dropped packet.</p>
    <p>You'll run all five on the course cluster and read what each caught: who connects where, how long handshakes take, timeout vs refused,
    where a packet died, and finally the whole story on one screen.</p>`,
  frames: [
    { x: 30, y: 30, w: 1140, h: 690, title: "kind cluster k8s-networking · one shared Linux kernel", kind: "cluster" },
    { x: 60, y: 110, w: 520, h: 520, title: "k8s-networking-worker", sub: "pod-a, pod-b, the ebpf-py workbench", kind: "node" },
    { x: 620, y: 110, w: 520, h: 520, title: "k8s-networking-worker2", sub: "pod-c, pizza-shop", kind: "node" },
  ],
  things: {
    you:   { x: 600, y: 680, icon: "user", size: 40, label: "you", sub: "python3 0X_….py" },
    ebpf:  { x: 330, y: 540, chip: true, cls: "ebpf", label: "ebpf-py Pod: bpftrace", sub: "privileged, hostPID" },
    podA:  { x: 160, y: 210, icon: "pod", size: 46, label: "pod-a", sub: "10.244.1.20" },
    podB:  { x: 440, y: 210, icon: "pod", size: 46, label: "pod-b", sub: "10.244.1.148 · nginx :80" },
    hook:  { x: 300, y: 380, chip: true, cls: "ebpf", label: "kernel hooks", sub: "sock state · retransmit · kfree_skb" },
    podC:  { x: 760, y: 210, icon: "pod", size: 46, label: "pod-c", sub: "10.244.2.105" },
    shop:  { x: 1000, y: 210, icon: "pod", size: 46, label: "pizza-shop", sub: "10.244.2.223" },
    kit:   { x: 880, y: 400, icon: "svc", size: 46, label: "kitchen Service", sub: "10.96.219.239" },
  },
  edges: [
    ["you", "ebpf", { dash: true, via: [[330, 680]] }], ["ebpf", "hook", { dash: true }],
    ["podA", "podB"], ["podC", "podB", { via: [[760, 88], [440, 88]] }], ["shop", "kit"], ["hook", "podB", { dash: true }],
  ],
  glossary: {
    onnode: ["ON_NODE", "Module 15's switch for cluster mode: each lab sends its eBPF program to a privileged Pod on the node instead of running it locally."],
    tracepoint: ["tracepoint", "A fixed, stable hook in the kernel (like 'a TCP socket changed state') where an eBPF program runs on every event."],
    synsent: ["SYN_SENT", "The TCP state after sending a SYN and before getting any answer. Retransmits here mean nobody answered at all."],
    kfree: ["kfree_skb", "The kernel function that throws a packet away. Its tracepoint says why (a drop reason) and where (the calling function)."],
    tcingress: ["TC_INGRESS", "Drop reason: a program on the traffic-control ingress hook said drop. That's where Cilium's eBPF lives."],
  },
  steps: [
    {
      title: "A workbench on the node",
      lead: "One privileged Pod, and every lab can reach the node's kernel.",
      focus: [20, 100, 1160, 640],
      hl: ["ebpf", "you"],
      path: ["you", "ebpf"],
      tag: "ON_NODE",
      tone: "virtual",
      cmd: ["kubectl apply -f 15-ebpf-python/labs/bpftrace-pod.yaml", "export ON_NODE=\"kubectl -n kube-system exec -i ebpf-py --\"", "$ON_NODE bpftrace -e 'BEGIN { printf(\"eBPF works!\\n\"); exit(); }'"],
      out: ["Attaching 1 probe...", "eBPF works!"],
      body: `<p>Each lab is a Python script that builds a small bpftrace program, runs it, and turns the raw events into something readable. With
        <dfn data-g="onnode">ON_NODE</dfn> set, the program runs in the <code>ebpf-py</code> Pod on the worker node instead of on your laptop.</p>
        <p>kind's nodes are containers sharing one Linux kernel, so that one Pod sees every Pod on every node.</p>`,
      go: { href: "/15-ebpf-python/", text: "Module 15: eBPF with Python" },
    },
    {
      title: "Lab 1, the Snitch: who connects where?",
      lead: "Same Service, two callers. The kernel sees two different destinations.",
      focus: [20, 100, 1160, 560],
      hl: ["podA", "kit", "hook"],
      path: ["podA", "hook"],
      tag: "inet_sock_set_state → SYN_SENT",
      cmd: ["python3 01_who_connects.py 15 &", "kubectl exec pod-a -- curl -s -o /dev/null $SVC", "docker exec k8s-networking-worker curl -s -o /dev/null $SVC"],
      out: ["PROCESS              PID  FROM            -> TO                    KIND", "curl               29204  10.244.1.20     -> 10.96.219.239:80      🎯 service", "curl               29232  10.244.1.25     -> 10.244.2.171:80       📦 pod"],
      body: `<p>The Snitch hooks the <dfn data-g="tracepoint">tracepoint</dfn> for TCP state changes and prints every socket entering SYN_SENT, with the
        process that opened it. Python labels each destination using the cluster's address plan.</p>
        <p>pod-a's socket opens to the kitchen <b>Service</b>. The node's socket already points at a kitchen <b>Pod</b>: Cilium's socket load balancer
        rewrote it inside <code>connect()</code> (Lesson 12).</p>`,
    },
    {
      title: "Lab 2, the Stopwatch: how long is a handshake?",
      lead: "10 handshakes to a Pod on the same node, 10 to one across the tunnel.",
      focus: [20, 100, 1160, 560],
      hl: ["podA", "podB", "podC"],
      path: ["podA", "podB"],
      tag: "SYN → ESTABLISHED",
      cmd: ["python3 02_handshake_timer.py 25 &", "for i in $(seq 10); do kubectl exec pod-a -- curl -s -o /dev/null $POD_B; kubectl exec pod-a -- curl -s -o /dev/null $POD_C; done"],
      out: ["DESTINATION            KIND      COUNT   MIN µs   AVG µs   MAX µs  AVG (log scale)", "10.244.1.148:80        pod          10       68       86      134  ██████", "10.244.2.105:80        pod          10      160      187      221  █████████"],
      body: `<p>The Stopwatch records the time when a socket enters SYN_SENT and again when it reaches ESTABLISHED, in a map keyed by socket.</p>
        <p>Same node (pod-b): <b>86 µs</b> on average. Other node (pod-c), through VXLAN: <b>187 µs</b>, about twice as long. The tunnel trip is real
        and measurable.</p>`,
      why: `<b>Why no internet line?</b> The guide's version also curls example.com, to show the internet costing far more. The cluster used for this capture has
        no internet access (curl exit 6, couldn't resolve), so that line is left out.`,
    },
    {
      title: "Lab 3, the Retransmit Radar: timeout or refused?",
      lead: "Only pod-a may reach pod-b, on port 80. Two calls hang the same way.",
      focus: [20, 100, 1160, 560],
      hl: ["podC", "podA", "podB"],
      path: ["podC", "podB"],
      tag: "SYN… SYN… SYN…",
      tone: "bad",
      cmd: ["kubectl apply -f 14-cilium-deep-dive/manifests/allow-a-to-b.yaml", "python3 03_retransmit_radar.py 20 &", "kubectl exec pod-c -- curl -s -m 5 -o /dev/null $POD_B ; echo \"pod-c exit=$?\"", "kubectl exec pod-a -- curl -s -m 5 -o /dev/null $POD_B:8080 ; echo \"pod-a exit=$?\""],
      out: ["retransmit #1   10.244.2.105:53972 -> 10.244.1.148:80 (pod) in SYN_SENT  🚫 nobody answers the SYN: dropped by policy/firewall, or host gone", "…", "pod-c exit=28", "retransmit #1   10.244.1.20:42138 -> 10.244.1.148:8080 (pod) in SYN_SENT  🚫 nobody answers the SYN: dropped by policy/firewall, or host gone", "…", "pod-a exit=28", "Summary:", "    4 x  10.244.1.148:80        SYN_SENT", "    4 x  10.244.1.148:8080      SYN_SENT"],
      body: `<p>pod-c isn't allowed: its SYN is retransmitted 4 times in <dfn data-g="synsent">SYN_SENT</dfn>, then curl gives up (exit 28, timeout).</p>
        <p>The sneaky one is pod-a to <b>port 8080</b>. Nothing listens there, so you'd expect <i>refused</i>. But the policy only allows port 80, so
        Cilium drops the SYN before it reaches pod-b's kernel, and nobody sends a reset.</p>`,
      remember: "Refused proves the packet arrived. A timeout with SYN retransmits proves it didn't.",
    },
    {
      title: "Lab 4, the Drop Detective: who killed it, and why?",
      lead: "The kernel's own reason for each dropped packet, and the function that dropped it.",
      focus: [20, 100, 1160, 560],
      hl: ["podC", "podB", "hook"],
      path: ["podC", "podB"],
      tag: "kfree_skb: TC_INGRESS",
      tone: "bad",
      cmd: ["python3 04_drop_detective.py 12 &", "kubectl exec pod-c -- curl -s -m 4 -o /dev/null $POD_B ; echo \"pod-c exit=$?\""],
      out: [" DROPS  REASON                 DROPPED IN KERNEL FUNCTION", "    70  QUEUE_PURGE            sk_stream_kill_queues", "    29  TCP_ABORT_ON_DATA      tcp_v4_do_rcv", "    13  TCP_OLD_SEQUENCE       tcp_validate_incoming", "    12  SOCKET_CLOSE           unix_release_sock", "     4  TC_INGRESS             __netif_receive_skb_core.constprop.0", "     3  QUEUE_PURGE            skb_queue_purge_reason", "     1  NO_SOCKET              ping_rcv"],
      body: `<p>Every packet the kernel throws away goes through <dfn data-g="kfree">kfree_skb</dfn>, with a reason. The Detective counts them.</p>
        <p>The policy drop is the <b>4 × <dfn data-g="tcingress">TC_INGRESS</dfn></b>: pod-c's SYN and its 3 retries, killed by a program on the
        traffic-control hook. That's Cilium's eBPF.</p>
        <p>The rest is a whole busy cluster's normal housekeeping, like <code>QUEUE_PURGE</code> (data freed when a socket closes). Not every drop is a problem.</p>`,
      real: [
        { kind: "CILIUM MONITOR", title: "Cilium's side of the same kind of drop (from Lesson 10's run)", cmd: "cilium-dbg monitor --type drop",
          out: "xx drop (Policy denied) flow 0x79a2903a to endpoint 393, ifindex 5, file bpf_lxc.c:2401, , identity 2546->54554: 10.244.1.86:36470 -> 10.244.2.137:80 tcp SYN",
          rows: [["Your Detective", "Where in the kernel, and the kernel's reason: a tc program said drop."], ["Cilium / Hubble", "Cilium's reason: Policy denied, from identity to identity."]] },
      ],
    },
    {
      title: "Lab 5, the X-Ray: the whole story on one screen",
      lead: "Four probes in one program: connect, established, retransmit, drop.",
      focus: [20, 100, 1160, 640],
      hl: ["podA", "podB", "podC", "shop", "kit", "hook"],
      path: ["podC", "podB"],
      tag: "🔌 → 🗑️ → 🔁 → 🗑️",
      tone: "bad",
      cmd: ["python3 05_xray.py 14 &", "kubectl exec pod-a -- curl -s -o /dev/null -w \"pod-a %{http_code}\\n\" $POD_B", "kubectl exec pod-c -- curl -s -m 3 -o /dev/null $POD_B; echo \"pod-c exit=$?\""],
      out: ["🩻 Network X-Ray is on. Make some traffic! (Ctrl-C to stop)", "   2.5s 🔌 curl              10.244.2.223 -> 10.96.219.239:80      [service]", "pod-a 200", "   3.0s 🔌 curl               10.244.1.20 -> 10.244.1.148:80       [pod]", "   3.0s ✅ handshake with 10.244.1.148:80       took     125 µs", "   3.1s 🔌 curl              10.244.2.105 -> 10.244.1.148:80       [pod]", "   3.1s 🗑️  dropped: TC_INGRESS           in __netif_receive_skb_core.constprop.0", "   3.5s 🔌 curl              10.244.2.223 -> 10.96.219.239:80      [service]", "   4.1s 🔁 retransmit to 10.244.1.148:80       in SYN_SENT", "   4.1s 🗑️  dropped: TC_INGRESS           in __netif_receive_skb_core.constprop.0", "   5.1s 🔁 retransmit to 10.244.1.148:80       in SYN_SENT", "   5.1s 🗑️  dropped: TC_INGRESS           in __netif_receive_skb_core.constprop.0", "pod-c exit=28", "Totals: connections=133, handshakes=132, drops=148, retransmits=2"],
      body: `<p>Three stories, told by the kernel:</p>
        <ul><li><b>pod-a → pod-b</b>: connect, handshake in 125 µs, 200.</li>
        <li><b>pod-c → pod-b</b>: connect, <b>dropped</b> by the tc hook, retransmit, dropped again, every second until curl gives up.</li>
        <li><b>10.244.2.223 → the kitchen Service, every second</b>: that's the pizza-shop's heartbeat, the same one the live console narrates.</li></ul>`,
      real: [
        { kind: "RADAR", title: "The same three stories in Radar (a later run of the same scene, last 1 minute)", cmd: "./scripts/visual-lab.sh up   # then Live Traffic, namespace default, 1 minute", img: "radar/l13-traffic.png",
          rows: [["pizza-shop → kitchen (orange)", "The heartbeat your X-Ray saw every second: the busiest edge."], ["pod-a → pod-b", "Forwarded."], ["pod-c → pod-b", "Dropped, in the Flows table. Your X-Ray showed where in the kernel (TC_INGRESS); Radar shows the map."]] },
      ],
      why: `<b>Use it for real:</b> keep the X-Ray running while you work through Module 12's 3 AM incidents. Write down what it told you before you
        read the solution. That's how you train your instincts.`,
      go: { href: "?lesson=ebpf", text: "Lesson 10: the eBPF Cilium itself runs" },
    },
  ],
  end: {
    title: "You built an X-ray machine",
    html: `<ol>
      <li><b>The Snitch</b> (sock state tracepoint): who connects where; Service IPs vanish for node processes.</li>
      <li><b>The Stopwatch</b>: handshake time; the VXLAN trip about doubles it here.</li>
      <li><b>The Retransmit Radar</b>: SYN retransmits mean dropped, not refused.</li>
      <li><b>The Drop Detective</b> (kfree_skb): the kernel's reason and function; Cilium's drops are TC_INGRESS.</li>
      <li><b>The X-Ray</b>: all four probes, one connection's whole story.</li></ol>
      <p>Hands on: <a href="/15-ebpf-python/">Module 15</a>, with challenges to extend each tool.</p>`,
    cmd: ["kubectl delete -f 15-ebpf-python/labs/bpftrace-pod.yaml; unset ON_NODE"],
  },
});
