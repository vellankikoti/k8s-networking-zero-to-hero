// Lesson: locked doors.  NetworkPolicy and CiliumNetworkPolicy (Module 09's manifests)
//
// Every number and output was captured on the course cluster on one run.
// Your IPs, names and identity numbers will differ.
Explorer.lesson({
  id: "network-policy",
  title: "Locked doors (NetworkPolicy)",
  level: "LESSON 3",
  minutes: 8,
  intro: `
    <p class="lead">By default, every Pod in a Kubernetes cluster can talk to every other Pod. Convenient, and dangerous: one compromised Pod
    can reach your database. A <dfn data-g="netpol">NetworkPolicy</dfn> turns that into <i>"only who I allow"</i>.</p>
    <p>You'll lock every door, watch a request die <b>on arrival at the other node</b>, open the door for the right caller only, and then go
    further than Kubernetes can: allow <code>GET</code> but refuse <code>POST</code>.</p>`,
  frames: [
    { x: 30, y: 150, w: 1140, h: 560, title: "kind cluster · namespace default", kind: "cluster" },
    { x: 60, y: 240, w: 500, h: 400, title: "worker", sub: "eth0 172.18.0.2 · Pods 10.244.1.0/24", kind: "node" },
    { x: 600, y: 240, w: 540, h: 400, title: "worker2", sub: "eth0 172.18.0.3 · Pods 10.244.2.0/24", kind: "node" },
  ],
  things: {
    podA:  { x: 160, y: 330, icon: "pod", label: "pod-a", sub: "10.244.1.70 · id 32015" },
    k1:    { x: 420, y: 330, icon: "pod", label: "kitchen-6z6c8", sub: "10.244.1.117" },
    lxcA:  { x: 160, y: 430, chip: true, label: "lxc" },
    lxcK1: { x: 420, y: 430, chip: true, label: "lxc" },
    bpf1:  { x: 290, y: 505, chip: true, cls: "ebpf", label: "Cilium eBPF" },
    vx1:   { x: 290, y: 585, chip: true, cls: "tunnel", label: "cilium_vxlan" },
    shop:  { x: 700, y: 330, icon: "pod", label: "pizza-shop", sub: "10.244.2.120 · id 30471" },
    k2:    { x: 880, y: 330, icon: "pod", label: "kitchen-djjqt", sub: "10.244.2.159" },
    k3:    { x: 1050, y: 330, icon: "pod", label: "kitchen-jdlkg", sub: "10.244.2.57" },
    lxcS:  { x: 700, y: 430, chip: true, label: "lxc" },
    lxcK2: { x: 880, y: 430, chip: true, label: "lxc" },
    lxcK3: { x: 1050, y: 430, chip: true, label: "lxc" },
    bpf2:  { x: 880, y: 505, chip: true, cls: "ebpf", label: "Cilium eBPF" },
    envoy: { x: 1050, y: 505, chip: true, cls: "ebpf", label: "Envoy (L7)" },
    vx2:   { x: 880, y: 585, chip: true, cls: "tunnel", label: "cilium_vxlan" },
    bridge:{ x: 585, y: 670, chip: true, label: "kind bridge · 172.18.0.0/16" },
    npDeny:  { x: 230, y: 75, icon: "netpol", size: 40, virtual: true, label: "default-deny-ingress", sub: "podSelector: {}" },
    npAllow: { x: 600, y: 75, icon: "netpol", size: 40, virtual: true, label: "kitchen-allow-pizza-shop", sub: "from app=pizza-shop" },
    npL7:    { x: 970, y: 75, icon: "netpol", size: 40, virtual: true, label: "kitchen-l7 (Cilium)", sub: "pod-a: GET / and /api/*" },
  },
  edges: [
    ["podA", "lxcA"], ["k1", "lxcK1"], ["lxcA", "bpf1"], ["lxcK1", "bpf1"], ["bpf1", "vx1"],
    ["vx1", "bridge", { via: [[290, 670]] }], ["bridge", "vx2", { via: [[880, 670]] }],
    ["vx2", "bpf2"], ["bpf2", "lxcS"], ["bpf2", "lxcK2"], ["bpf2", "lxcK3"], ["lxcS", "shop"], ["lxcK2", "k2"], ["lxcK3", "k3"],
    ["bpf2", "envoy"], ["envoy", "lxcK2"],
    ["npDeny", "k1", { dash: true }], ["npDeny", "k2", { dash: true }], ["npAllow", "k2", { dash: true }], ["npL7", "k2", { dash: true }], ["npL7", "k3", { dash: true }],
  ],
  glossary: {
    netpol: ["NetworkPolicy", "A Kubernetes object that says which Pods may receive (ingress) or send (egress) traffic, chosen by labels."],
    deny: ["default deny", "A policy that selects every Pod (podSelector: {}) and allows nothing in. From then on, every allowed path must be written down."],
    ingress: ["ingress policy", "Rules about traffic coming IN to the selected Pods. Enforced on the node where those Pods live."],
    identity: ["security identity", "A number Cilium gives each set of Pod labels. Policies are compiled into rules about identities, not IPs."],
    l7: ["L7 policy", "A rule about the request itself (HTTP method and path), not just ports. Cilium sends that traffic through its built-in Envoy proxy."],
    additive: ["additive", "Policies never subtract. A Pod's allowed traffic is the union of every policy that selects it."],
    syn: ["SYN", "The first packet of a TCP connection. When it gets no answer, TCP retries after about 1 second, then 2, then 4..."],
  },
  steps: [
    {
      title: "Every door is open",
      lead: "Without policies, anyone can call the kitchen.",
      focus: [20, 130, 1160, 600],
      hl: ["podA", "shop", "k1", "k2", "k3"],
      path: ["podA", "lxcA", "bpf1", "vx1", "bridge", "vx2", "bpf2", "lxcK3", "k3"],
      tag: "GET http://kitchen",
      tone: "ok",
      cmd: ["kubectl exec pod-a -- curl -s -o /dev/null -w '%{http_code}' http://kitchen", "kubectl logs deploy/pizza-shop --tail=2"],
      out: ["200", "✅ 16:57:44 order cooked by kitchen-59dcddf65b-jdlkg", "✅ 16:57:45 order cooked by kitchen-59dcddf65b-jdlkg"],
      body: `<p>pod-a is a random test Pod. The pizza-shop is the kitchen's real customer. Right now both get in: Kubernetes allows all traffic until
        a <dfn data-g="netpol">NetworkPolicy</dfn> says otherwise.</p>
        <p>Ask yourself: should a random Pod be able to order from the kitchen?</p>`,
    },
    {
      title: "Lock every door",
      lead: "One small policy selects every Pod and allows nothing in.",
      focus: [20, 20, 1160, 400],
      hl: ["npDeny", "k1", "k2", "k3", "podA", "shop"],
      cmd: ["kubectl apply -f 09-network-policy/manifests/01-default-deny.yaml"],
      out: ["networkpolicy.networking.k8s.io/default-deny-ingress created"],
      body: `<p><code>podSelector: {}</code> means <i>every Pod in this namespace</i>. <code>policyTypes: [Ingress]</code> with no rules means
        <i>nobody may come in</i>. That's a <dfn data-g="deny">default deny</dfn>.</p>
        <p>Cilium compiles it into its eBPF maps on every node within seconds. Nothing restarts.</p>`,
      real: [
        { kind: "YAML", title: "09-network-policy/manifests/01-default-deny.yaml", cmd: "",
          out: "apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: default-deny-ingress\nspec:\n  podSelector: {}\n  policyTypes:\n    - Ingress",
          rows: [["podSelector: {}", "Selects every Pod in the namespace."], ["policyTypes: Ingress", "About traffic coming in. No ingress rules = nothing allowed."]] },
      ],
      remember: "Start from 'deny everything in', then allow each path you need on purpose.",
      go: { href: "/09-network-policy/", text: "Module 09: Network policy" },
    },
    {
      title: "pod-a knocks, and dies at the door",
      lead: "The packet crosses the tunnel, then worker2 drops it on arrival.",
      focus: [20, 130, 1160, 600],
      hl: ["podA", "lxcA", "bpf1", "vx1", "bridge", "vx2", "bpf2", "k3", "npDeny"],
      path: ["podA", "lxcA", "bpf1", "vx1", "bridge", "vx2", "bpf2"],
      tag: "SYN → kitchen-jdlkg",
      tone: "bad",
      cmd: ["kubectl exec pod-a -- curl -s -m 3 -o /dev/null -w '%{http_code}' http://kitchen"],
      out: ["000", "command terminated with exit code 28"],
      body: `<p>pod-a's node lets the packet out: the policy is about traffic coming <i>in</i> to kitchens. So the SYN crosses the tunnel to worker2.
        There, before it reaches the kitchen's cable, Cilium checks the <dfn data-g="ingress">ingress policy</dfn> and drops it. Silently: no
        "rejected" message goes back.</p>
        <p>pod-a hears nothing, so TCP <dfn data-g="syn">tries again</dfn> one second later. Dropped again. After 3 seconds curl gives up: exit
        code 28, a timeout.</p>`,
      real: [
        { kind: "HUBBLE", title: "Dropped on worker2, and the retry 1 second later", cmd: "hubble observe --verdict DROPPED --print-node-name",
          out: "16:57:52.929 [k8s-networking-worker2]: default/pod-a:52574 (ID:32015) <> default/kitchen-59dcddf65b-jdlkg:80 (ID:54615) Policy denied DROPPED (TCP Flags: SYN)\n16:57:53.953 [k8s-networking-worker2]: default/pod-a:52574 (ID:32015) <> default/kitchen-59dcddf65b-jdlkg:80 (ID:54615) policy-verdict:none INGRESS DENIED (TCP Flags: SYN)\n16:57:53.953 [k8s-networking-worker2]: default/pod-a:52574 (ID:32015) <> default/kitchen-59dcddf65b-jdlkg:80 (ID:54615) Policy denied DROPPED (TCP Flags: SYN)",
          rows: [["[k8s-networking-worker2]", "The kitchen's node: ingress is enforced where the protected Pod lives."], [":52574 twice", "Same connection: TCP's retry after ~1 s."], ["policy-verdict:none", "No rule allowed it."]] },
      ],
      why: `<b>Why let it cross the tunnel first?</b> An ingress rule belongs to the kitchen, so the kitchen's node enforces it, whoever sent the
        packet: a Pod on any node, or the outside world. Want to stop it at the source? Write an <i>egress</i> policy for pod-a.
        <b>Why silent?</b> Answering "rejected" would tell an attacker the port exists. A timeout (exit 28) is what a policy drop looks like
        from the inside: remember it for 3 AM (Module 12).`,
    },
    {
      title: "The real customer is locked out too",
      lead: "Default deny means everyone. The shop starts failing.",
      focus: [20, 130, 1160, 600],
      hl: ["shop", "lxcS", "bpf2", "vx2", "bridge", "vx1", "bpf1", "k1"],
      path: ["shop", "lxcS", "bpf2", "vx2", "bridge", "vx1", "bpf1"],
      tag: "SYN → kitchen-6z6c8",
      tone: "bad",
      cmd: ["kubectl logs deploy/pizza-shop --tail=2"],
      out: ["❌ 16:57:54 kitchen unreachable at http://kitchen", "❌ 16:57:57 kitchen unreachable at http://kitchen"],
      body: `<p>The shop's orders die the same way, this time on <b>worker</b>, because the Service picked kitchen-6z6c8 over there. Same rule,
        enforced on whichever node the chosen kitchen lives on.</p>`,
      real: [
        { kind: "HUBBLE", title: "The shop's order, dropped on worker", cmd: "hubble observe --verdict DROPPED --print-node-name",
          out: "16:57:52.647 [k8s-networking-worker]: default/pizza-shop-5567559f89-j92df:51692 (ID:30471) <> default/kitchen-59dcddf65b-6z6c8:80 (ID:54615) policy-verdict:none INGRESS DENIED (TCP Flags: SYN)\n16:57:52.647 [k8s-networking-worker]: default/pizza-shop-5567559f89-j92df:51692 (ID:30471) <> default/kitchen-59dcddf65b-6z6c8:80 (ID:54615) Policy denied DROPPED (TCP Flags: SYN)" },
      ],
    },
    {
      title: "Open the door for the shop only",
      lead: "An allow rule chooses callers by label, not by IP.",
      focus: [380, 20, 800, 650],
      hl: ["npAllow", "shop", "lxcS", "bpf2", "lxcK2", "k2"],
      path: ["shop", "lxcS", "bpf2", "lxcK2", "k2"],
      tag: "from app=pizza-shop ✓",
      tone: "ok",
      cmd: ["kubectl apply -f 09-network-policy/manifests/02-allow-shop-to-kitchen.yaml", "kubectl logs deploy/pizza-shop --tail=2"],
      out: ["networkpolicy.networking.k8s.io/kitchen-allow-pizza-shop created", "✅ 16:58:18 order cooked by kitchen-59dcddf65b-jdlkg", "✅ 16:58:19 order cooked by kitchen-59dcddf65b-jdlkg"],
      body: `<p>The new policy selects Pods with <code>app: kitchen</code> and allows ingress on TCP 80 from Pods with <code>app: pizza-shop</code>.
        Policies are <dfn data-g="additive">additive</dfn>: deny-all plus this rule means "only the shop".</p>
        <p>No IP appears anywhere in the rule. The shop can restart, move nodes and change IP all day: it keeps its label, so it keeps its
        <dfn data-g="identity">identity</dfn> (30471), so it stays allowed.</p>`,
      real: [
        { kind: "RADAR", title: "Radar's topology with Policies on: both policies attached to the kitchen (a later run)", cmd: "./scripts/visual-lab.sh up   # then Topology \u2192 Policies", img: "radar/l3-topology.png",
          rows: [["NetworkPolicy default-deny-ingress", "podSelector {} selects every Pod: drawn on its own, it applies to all."], ["kitchen-allow-pizza-shop → Deployment kitchen", "The allow rule, linked to the Pods it selects (app=kitchen)."]] },
        { kind: "YAML", title: "09-network-policy/manifests/02-allow-shop-to-kitchen.yaml", cmd: "",
          out: "spec:\n  podSelector:\n    matchLabels:\n      app: kitchen\n  policyTypes:\n    - Ingress\n  ingress:\n    - from:\n        - podSelector:\n            matchLabels:\n              app: pizza-shop\n      ports:\n        - protocol: TCP\n          port: 80" },
      ],
    },
    {
      title: "Same kitchen, same moment, two answers",
      lead: "The shop is allowed and pod-a is denied, about a second apart.",
      focus: [20, 130, 1160, 600],
      hl: ["podA", "shop", "k2", "bpf2", "npAllow"],
      path: ["podA", "lxcA", "bpf1", "vx1", "bridge", "vx2", "bpf2"],
      tag: "id 32015 ✗",
      tone: "bad",
      cmd: ["kubectl exec pod-a -- curl -s -m 3 -o /dev/null -w '%{http_code}' http://kitchen"],
      out: ["000", "command terminated with exit code 28"],
      body: `<p>Look at the two verdicts below: the same kitchen Pod, kitchen-djjqt, on the same node, about a second apart. One caller is <b>ALLOWED</b>, the other
        <b>DENIED</b>. The only difference is the identity on the packet: <b>30471</b> (app=pizza-shop) or <b>32015</b> (app=pod-a).</p>`,
      real: [
        { kind: "RADAR", title: "Radar: the shop allowed, pod-a dropped (a later run of the same policies, last 1 minute)", cmd: "./scripts/visual-lab.sh up   # then Live Traffic, focus default/kitchen, 1 minute", img: "radar/l3-traffic.png",
          rows: [["pod-a → kitchen · 111 (grey dashes)", "Dropped: in Radar's data every pod-a → kitchen connection has the verdict dropped."], ["pizza-shop → kitchen · 395 (orange dashes)", "Forwarded: orange dashes are Radar's hot path, the busiest edge."]] },
        { kind: "HUBBLE", title: "Policy verdicts on worker2", cmd: "hubble observe --to-label app=kitchen --type policy-verdict --print-node-name",
          out: "16:58:21.697 [k8s-networking-worker2]: default/pod-a:46506 (ID:32015) <> default/kitchen-59dcddf65b-djjqt:80 (ID:54615) policy-verdict:none INGRESS DENIED (TCP Flags: SYN)\n16:58:22.784 [k8s-networking-worker2]: default/pizza-shop-5567559f89-j92df:37602 (ID:30471) -> default/kitchen-59dcddf65b-djjqt:80 (ID:54615) policy-verdict:L3-L4 INGRESS ALLOWED (TCP Flags: SYN)",
          rows: [["ID:32015 DENIED", "pod-a: no rule allows app=pod-a."], ["ID:30471 ALLOWED", "The shop: matched kitchen-allow-pizza-shop."], ["L3-L4", "Decided on addresses and ports (identities and TCP 80)."]] },
        { kind: "TERMINAL", title: "Both policies, side by side", cmd: "kubectl get networkpolicy",
          out: "NAME                       POD-SELECTOR   AGE\ndefault-deny-ingress       <none>         38s\nkitchen-allow-pizza-shop   app=kitchen    9s" },
      ],
      remember: "Policies match labels. Cilium turns labels into identities and checks the identity on every packet.",
    },
    {
      title: "Go further: allow GET, refuse POST",
      lead: "Kubernetes policies stop at ports. Cilium can read the HTTP request.",
      focus: [580, 20, 600, 640],
      hl: ["npL7", "bpf2", "envoy", "k2"],
      path: ["bpf2", "envoy", "lxcK2", "k2"],
      tag: "GET / ✓",
      tone: "ok",
      cmd: ["kubectl apply -f 09-network-policy/manifests/03-kitchen-l7.yaml", "kubectl exec pod-a -- curl -s -o /dev/null -w '%{http_code}' http://kitchen/", "kubectl exec pod-a -- curl -s -o /dev/null -w '%{http_code}' http://kitchen/api/menu"],
      out: ["ciliumnetworkpolicy.cilium.io/kitchen-l7 created", "200", "200"],
      body: `<p>A <code>CiliumNetworkPolicy</code> can add <code>rules: http:</code> to a port. Now pod-a may call the kitchen, but only
        <code>GET /</code> and <code>GET /api/...</code>. That's an <dfn data-g="l7">L7 policy</dfn>.</p>
        <p>To check a method and a path, something has to read the request. Cilium sends this traffic through its built-in <b>Envoy</b> proxy on
        the kitchen's node. GET requests pass.</p>`,
      real: [
        { kind: "YAML", title: "09-network-policy/manifests/03-kitchen-l7.yaml (the pod-a part)", cmd: "",
          out: "  ingress:\n    - fromEndpoints:\n        - matchLabels:\n            app: pod-a\n      toPorts:\n        - ports:\n            - port: \"80\"\n              protocol: TCP\n          rules:\n            http:\n              - method: GET\n                path: \"/\"\n              - method: GET\n                path: \"/api/.*\"" },
      ],
      go: { href: "/09-network-policy/", text: "Module 09: L7 and DNS-based policies" },
    },
    {
      title: "POST / and GET /admin: 403",
      lead: "Envoy answers for the kitchen. The kitchen never sees the request.",
      focus: [20, 20, 1160, 690],
      hl: ["podA", "envoy", "npL7"],
      path: ["podA", "lxcA", "bpf1", "vx1", "bridge", "vx2", "bpf2", "envoy"],
      tag: "POST / ✗ 403",
      tone: "bad",
      cmd: ["kubectl exec pod-a -- curl -s -X POST http://kitchen/", "kubectl exec pod-a -- curl -s http://kitchen/admin"],
      out: ["Access denied", "Access denied"],
      body: `<p>This time pod-a gets an answer instead of a timeout: <b>403 Access denied</b>, written by Envoy. The TCP connection was allowed
        (pod-a may talk to port 80); the <i>request</i> wasn't.</p>
        <p>That's the difference between the two kinds of drops: <b>a timeout</b> means an L3/L4 policy dropped your packets; <b>a 403</b> means
        an L7 policy read your request and said no.</p>`,
      real: [
        { kind: "TERMINAL", title: "Four requests from pod-a under kitchen-l7", cmd: "kubectl exec pod-a -- curl ... (GET /, GET /api/menu, POST /, GET /admin)",
          out: "GET /        -> 200\nGET /api/menu -> 200\nAccess denied\n  <- POST / -> 403\nAccess denied\n  <- GET /admin -> 403" },
        { kind: "HUBBLE", title: "Hubble sees the HTTP requests, and which were dropped", cmd: "hubble observe --from-pod default/pod-a --type l7 --print-node-name",
          out: "[k8s-networking-worker2]: default/pod-a:32862 (ID:32015) -> default/kitchen-59dcddf65b-djjqt:80 (ID:54615) http-request FORWARDED (HTTP/1.1 GET http://kitchen/)\n[k8s-networking-worker2]: default/pod-a:32864 (ID:32015) -> default/kitchen-59dcddf65b-jdlkg:80 (ID:54615) http-request FORWARDED (HTTP/1.1 GET http://kitchen/api/menu)\n[k8s-networking-worker2]: default/pod-a:32874 (ID:32015) -> default/kitchen-59dcddf65b-djjqt:80 (ID:54615) http-request DROPPED (HTTP/1.1 POST http://kitchen/)\n[k8s-networking-worker2]: default/pod-a:32880 (ID:32015) -> default/kitchen-59dcddf65b-jdlkg:80 (ID:54615) http-request DROPPED (HTTP/1.1 GET http://kitchen/admin)",
          rows: [["http-request FORWARDED", "Matched a GET rule: passed to the kitchen."], ["http-request DROPPED", "No rule for POST / or GET /admin: Envoy answered 403."]] },
      ],
      remember: "Timeout: an L3/L4 policy dropped the packets. 403 from Envoy: an L7 policy refused the request.",
    },
  ],
  end: {
    title: "You locked the doors, and opened the right ones",
    html: `<ol>
      <li><b>By default everything is allowed.</b> A policy that selects every Pod with no rules denies all ingress.</li>
      <li><b>Ingress is enforced on the protected Pod's node</b>, after the packet crossed the tunnel.</li>
      <li><b>Policy drops are silent:</b> the caller sees a timeout (curl exit 28) as TCP retries.</li>
      <li><b>Allow rules use labels.</b> Cilium turns labels into identities, so rules survive restarts and IP changes.</li>
      <li><b>Policies are additive:</b> deny-all + allow-shop = only the shop.</li>
      <li><b>Cilium L7 rules</b> send traffic through Envoy, which allows or refuses each request: 403, not a timeout.</li></ol>
      <p>Find drops on your own cluster with <code>hubble observe --verdict DROPPED</code>, or watch them turn red in the live network console.</p>`,
    cmd: ["kubectl delete -f 09-network-policy/manifests/   # open the doors again"],
  },
});
