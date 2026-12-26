// Lesson: the DNS ndots trap.  One name, eight questions.
//
// Every number and output was captured on the course cluster on one run, with
// Module 06's dns-visibility policy so Hubble shows each DNS question and answer.
Explorer.lesson({
  id: "dns-ndots",
  title: "One name, eight questions (DNS and ndots)",
  level: "LESSON 6",
  minutes: 6,
  intro: `
    <p class="lead">pod-c looks up <code>api.github.com</code>. You'd expect one question to the phone book. Hubble counted
    <b>eight</b>, and six of them got the answer <i>"no such name"</i>.</p>
    <p>That's the <dfn data-g="ndots">ndots</dfn> trap: invisible, on by default in every Pod, and a classic cause of slow apps and overloaded
    DNS. Watch it happen, then fix it with one character.</p>`,
  frames: [
    { x: 30, y: 30, w: 1140, h: 690, title: "kind cluster · k8s-networking", kind: "cluster" },
    { x: 60, y: 200, w: 470, h: 420, title: "worker2", sub: "172.18.0.4 · Pods 10.244.1.0/24", kind: "node" },
    { x: 580, y: 200, w: 560, h: 420, title: "worker", sub: "172.18.0.3 · Pods 10.244.2.0/24", kind: "node" },
  ],
  things: {
    podC:   { x: 180, y: 320, icon: "pod", label: "pod-c", sub: "10.244.1.71" },
    conf:   { x: 380, y: 320, chip: true, label: "/etc/resolv.conf", sub: "ndots:5 · 3 search domains" },
    bpf2:   { x: 180, y: 450, chip: true, cls: "ebpf", label: "Cilium eBPF" },
    vx2:    { x: 180, y: 550, chip: true, cls: "tunnel", label: "cilium_vxlan" },
    dns1:   { x: 760, y: 320, icon: "pod", label: "coredns-c6dww", sub: "10.244.2.127" },
    dns2:   { x: 940, y: 320, icon: "pod", label: "coredns-gp4bc", sub: "10.244.2.106" },
    bpf1:   { x: 850, y: 450, chip: true, cls: "ebpf", label: "Cilium eBPF" },
    vx1:    { x: 700, y: 550, chip: true, cls: "tunnel", label: "cilium_vxlan" },
    up:     { x: 1060, y: 550, chip: true, label: "upstream DNS", sub: "forward . /etc/resolv.conf" },
    svcDNS: { x: 600, y: 105, icon: "svc", size: 40, virtual: true, label: "kube-dns", sub: "10.96.0.10" },
    bridge: { x: 440, y: 670, chip: true, label: "kind bridge" },
  },
  edges: [
    ["podC", "conf", { dash: true }], ["podC", "bpf2"], ["bpf2", "vx2"], ["vx2", "bridge", { via: [[180, 670]] }],
    ["bridge", "vx1", { via: [[700, 670]] }], ["vx1", "bpf1"], ["bpf1", "dns1"], ["bpf1", "dns2"],
    ["dns2", "up", { via: [[1060, 320]] }],
    ["podC", "svcDNS", { dash: true, via: [[180, 105]] }], ["svcDNS", "dns1", { dash: true }], ["svcDNS", "dns2", { dash: true }],
  ],
  glossary: {
    ndots: ["ndots", "If a name has fewer dots than this (default 5 in Pods), the resolver tries the search domains first, before the name as written."],
    search: ["search domains", "Suffixes the resolver appends to short names: default.svc.cluster.local, svc.cluster.local, cluster.local."],
    fqdn: ["fully qualified name", "A name ending in a dot, like api.github.com. The trailing dot means 'this is complete, don't append anything'."],
    nxdomain: ["NXDOMAIN", "'Non-Existent Domain': DNS's answer for a name that doesn't exist."],
    aaaa: ["A and AAAA", "Two record types: A is an IPv4 address, AAAA an IPv6 address. Resolvers usually ask for both."],
    coredns: ["CoreDNS", "The cluster's DNS server. It answers cluster names itself and forwards everything else upstream."],
  },
  steps: [
    {
      title: "Every Pod gets the same DNS settings",
      lead: "Three search domains and ndots:5, written by the kubelet.",
      focus: [40, 40, 640, 420],
      hl: ["podC", "conf", "svcDNS"],
      cmd: ["kubectl exec pod-c -- cat /etc/resolv.conf"],
      out: ["search default.svc.cluster.local svc.cluster.local cluster.local", "nameserver 10.96.0.10", "options ndots:5"],
      body: `<p>The kubelet writes this file into every Pod. Two settings work together:</p>
        <ul><li><dfn data-g="search">search</dfn>: three suffixes to try.</li>
        <li><dfn data-g="ndots">ndots:5</dfn>: any name with <b>fewer than 5 dots</b> tries the suffixes <i>first</i>.</li></ul>
        <p>That's what lets you write <code>kitchen</code> instead of <code>kitchen.default.svc.cluster.local</code>. But almost every
        internet name has fewer than 5 dots too.</p>`,
      go: { href: "/06-dns-coredns/", text: "Module 06: DNS and CoreDNS" },
    },
    {
      title: "A cluster name: found on the first try",
      lead: "kitchen → kitchen.default.svc.cluster.local → answered.",
      focus: [40, 180, 1120, 520],
      hl: ["podC", "bpf2", "vx2", "bridge", "vx1", "bpf1", "dns1"],
      path: ["podC", "bpf2", "vx2", "bridge", "vx1", "bpf1", "dns1"],
      tag: "A? kitchen.default.svc.cluster.local",
      cmd: ["kubectl exec pod-c -- getent hosts kitchen"],
      out: ["10.96.231.217     kitchen.default.svc.cluster.local  kitchen"],
      body: `<p><code>kitchen</code> has 0 dots, so the first search domain is tried first: <code>kitchen.default.svc.cluster.local</code>, and it
        exists. One name, asked for both record types (<dfn data-g="aaaa">A and AAAA</dfn>).</p>
        <p>Notice the trip: pod-c is on worker2, both CoreDNS Pods are on worker. Every DNS question crosses the tunnel.</p>`,
      real: [
        { kind: "RADAR", title: "Radar: pod-c's DNS questions to CoreDNS (a later run, with Hide System off, last 1 minute)", cmd: "./scripts/visual-lab.sh up   # then Live Traffic, Hide System off, focus default/pod-c", img: "radar/l6-traffic.png",
          rows: [["pod-c → coredns (kube-system) :53 · DNS · 1K", "Every question pod-c asked in the last minute. Radar hides kube-system unless you switch Hide System off."], ["DNS kitchen.default.svc.cluster.local.", "The question itself, in the flow table (needs Module 06's dns-visibility policy)."], ["red box", "Just Radar's colour for the kube-system namespace."]] },
        { kind: "HUBBLE", title: "pod-c's questions for 'kitchen'", cmd: "hubble observe --from-pod default/pod-c --protocol dns --print-node-name",
          out: "01:52:32.914 [k8s-networking-worker2]: default/pod-c:52095 (ID:20580) -> kube-system/coredns-559f6c778d-c6dww:53 (ID:1445) dns-request proxy FORWARDED (DNS Query kitchen.default.svc.cluster.local. AAAA)\n01:52:32.915 [k8s-networking-worker2]: default/pod-c:53127 (ID:20580) -> kube-system/coredns-559f6c778d-c6dww:53 (ID:1445) dns-request proxy FORWARDED (DNS Query kitchen.default.svc.cluster.local. A)" },
      ],
    },
    {
      title: "CoreDNS knows every Service",
      lead: "The kubernetes plugin answers cluster names; the rest is forwarded.",
      focus: [560, 40, 600, 600],
      hl: ["dns1", "dns2", "up"],
      body: `<p><dfn data-g="coredns">CoreDNS</dfn>'s config has two key lines. <code>kubernetes cluster.local</code>: answer anything ending in
        cluster.local from the Kubernetes API (Services, Pods). <code>forward . /etc/resolv.conf</code>: send every other name to the node's own DNS.</p>`,
      real: [
        { kind: "CONFIG", title: "The Corefile", cmd: "kubectl -n kube-system get configmap coredns -o jsonpath='{.data.Corefile}'",
          out: ".:53 {\n    errors\n    health {\n       lameduck 5s\n    }\n    ready\n    kubernetes cluster.local in-addr.arpa ip6.arpa {\n       pods insecure\n       fallthrough in-addr.arpa ip6.arpa\n       ttl 30\n    }\n    prometheus :9153\n    forward . /etc/resolv.conf {\n       max_concurrent 1000\n    }\n    cache 30 {\n       disable success cluster.local\n       disable denial cluster.local\n    }\n    loop\n    reload\n    loadbalance\n}",
          rows: [["kubernetes cluster.local", "Cluster names come from the Kubernetes API."], ["forward . /etc/resolv.conf", "Everything else goes to the node's DNS."], ["cache 30", "Outside answers are cached for 30 s."]] },
      ],
    },
    {
      title: "An internet name: three wrong guesses first",
      lead: "api.github.com has 2 dots. 2 < 5, so the search list goes first.",
      focus: [40, 180, 1120, 520],
      hl: ["podC", "conf", "bpf2", "vx2", "bridge", "vx1", "bpf1", "dns1", "dns2"],
      path: ["podC", "bpf2", "vx2", "bridge", "vx1", "bpf1", "dns2"],
      tag: "A? api.github.com.default.svc.cluster.local",
      cmd: ["kubectl exec pod-c -- getent hosts api.github.com"],
      out: ["140.82.113.5      api.github.com  api.github.com"],
      body: `<p>The answer arrives, so nothing looks wrong. But Hubble saw the resolver ask, in order:</p>
        <ol><li><code>api.github.com.default.svc.cluster.local</code> → <dfn data-g="nxdomain">NXDOMAIN</dfn></li>
        <li><code>api.github.com.svc.cluster.local</code> → NXDOMAIN</li>
        <li><code>api.github.com.cluster.local</code> → NXDOMAIN</li>
        <li><code>api.github.com</code> → finally, an answer</li></ol>
        <p>Each for A and AAAA: <b>8 questions, 6 "no such name"</b>, every one a round trip across the tunnel.</p>`,
      real: [
        { kind: "HUBBLE", title: "The 8 questions, in 6 milliseconds", cmd: "hubble observe --from-pod default/pod-c --protocol dns --print-node-name",
          out: "01:52:38.954 ... (DNS Query api.github.com.default.svc.cluster.local. AAAA)\n01:52:38.955 ... (DNS Query api.github.com.svc.cluster.local. AAAA)\n01:52:38.955 ... (DNS Query api.github.com.cluster.local. AAAA)\n01:52:38.957 ... (DNS Query api.github.com. AAAA)\n01:52:38.958 ... (DNS Query api.github.com.default.svc.cluster.local. A)\n01:52:38.959 ... (DNS Query api.github.com.svc.cluster.local. A)\n01:52:38.959 ... (DNS Query api.github.com.cluster.local. A)\n01:52:38.960 ... (DNS Query api.github.com. A)",
          rows: [["... ", "Each line: default/pod-c (ID:20580) -> kube-system/coredns-…:53 dns-request proxy FORWARDED, seen on worker2."]] },
        { kind: "HUBBLE", title: "And the answers (a second lookup of the same name)", cmd: "hubble observe --to-pod default/pod-c --protocol dns --print-node-name",
          out: "01:52:57.378 ... (DNS Answer RCode: Non-Existent Domain ... (Proxy api.github.com.default.svc...\n01:52:57.379 ... (DNS Answer RCode: Non-Existent Domain ... (Proxy api.github.com.svc.cluster...\n01:52:57.379 ... (DNS Answer RCode: Non-Existent Domain ... (Proxy api.github.com.cluster.loc...\n01:52:57.381 ... (DNS Answer  TTL: 4294967295 (Proxy api.github.com. AAAA))\n01:52:57.381 ... (DNS Answer RCode: Non-Existent Domain ... (Proxy api.github.com.default.svc...\n01:52:57.382 ... (DNS Answer RCode: Non-Existent Domain ... (Proxy api.github.com.svc.cluster...\n01:52:57.382 ... (DNS Answer RCode: Non-Existent Domain ... (Proxy api.github.com.cluster.loc...\n01:52:57.383 ... (DNS Answer \"140.82.113.5\" TTL: 30 (Proxy api.github.com. A))",
          rows: [["Non-Existent Domain ×6", "The three wrong guesses, for A and for AAAA."], ["api.github.com. AAAA", "Exists, but no IPv6 address: an empty answer."], ["\"140.82.113.5\" TTL: 30", "The real answer, finally."]] },
      ],
      why: `Six wasted questions per lookup sounds small. Multiply by every outgoing call of every Pod: an app calling an external API 500 times a
        second sends CoreDNS 4,000 questions a second instead of 1,000. Slow DNS then looks like a slow app, which is why Module 12 checks DNS early.`,
      remember: "Fewer than 5 dots? The Pod tries every search domain first.",
    },
    {
      title: "CoreDNS asks the outside world",
      lead: "For the real name, CoreDNS forwards upstream and caches the answer.",
      focus: [560, 180, 600, 520],
      hl: ["dns2", "up"],
      path: ["dns2", "up", "dns2"],
      tag: "api.github.com. → 140.82.113.5",
      tone: "ok",
      body: `<p><code>api.github.com.</code> doesn't end in cluster.local, so the <code>forward</code> line sends it to the node's DNS. The answer,
        140.82.113.5, comes back with TTL 30 and is cached, so the next Pod that asks within 30 seconds is answered straight from CoreDNS.</p>`,
    },
    {
      title: "The fix: one dot",
      lead: "A name ending in '.' is complete. No guessing.",
      focus: [40, 180, 1120, 520],
      hl: ["podC", "bpf2", "vx2", "bridge", "vx1", "bpf1", "dns2"],
      path: ["podC", "bpf2", "vx2", "bridge", "vx1", "bpf1", "dns2"],
      tag: "A? api.github.com.",
      tone: "ok",
      cmd: ["kubectl exec pod-c -- getent hosts api.github.com."],
      out: ["140.82.113.5      api.github.com  api.github.com api.github.com."],
      body: `<p>Add a trailing dot and the name becomes a <dfn data-g="fqdn">fully qualified name</dfn>. The resolver asks exactly one name: <b>2
        questions instead of 8</b>.</p>
        <p>Can't change the app's URLs? Lower ndots for that Pod instead. Module 06's <code>ndots-fixed-pod.yaml</code> sets <code>ndots: "2"</code>,
        so <code>api.github.com</code> (2 dots) is tried as written first.</p>`,
      real: [
        { kind: "HUBBLE", title: "With the trailing dot: 2 questions", cmd: "hubble observe --from-pod default/pod-c --protocol dns --print-node-name",
          out: "01:52:44.106 [k8s-networking-worker2]: default/pod-c:36796 (ID:20580) -> kube-system/coredns-559f6c778d-gp4bc:53 (ID:1445) dns-request proxy FORWARDED (DNS Query api.github.com. AAAA)\n01:52:44.108 [k8s-networking-worker2]: default/pod-c:46088 (ID:20580) -> kube-system/coredns-559f6c778d-c6dww:53 (ID:1445) dns-request proxy FORWARDED (DNS Query api.github.com. A)" },
        { kind: "YAML", title: "Or lower ndots for one Pod (06-dns-coredns/manifests/ndots-fixed-pod.yaml)", cmd: "",
          out: "apiVersion: v1\nkind: Pod\nmetadata:\n  name: dns-fixed\nspec:\n  dnsConfig:\n    options:\n      - name: ndots\n        value: \"2\"\n  containers:\n    - name: netshoot\n      image: nicolaka/netshoot\n      command: [\"sleep\", \"infinity\"]" },
      ],
      remember: "End external names with a dot, or lower ndots for Pods that mostly call the internet.",
      go: { href: "/06-dns-coredns/", text: "Module 06: the ndots trap, hands on" },
    },
  ],
  end: {
    title: "You counted the questions",
    html: `<ol>
      <li><b>Every Pod's resolv.conf</b> has three search domains and ndots:5.</li>
      <li><b>Short cluster names work</b> because the first search domain completes them.</li>
      <li><b>CoreDNS answers cluster.local itself</b> and forwards everything else.</li>
      <li><b>Internet names with fewer than 5 dots</b> try every search domain first: 8 questions, 6 NXDOMAIN.</li>
      <li><b>A trailing dot</b> (or a lower ndots) cuts it to 2.</li></ol>
      <p>Watch your own Pods' DNS in the live network console, or with <code>hubble observe --protocol dns</code> after applying Module 06's
      dns-visibility policy.</p>`,
    cmd: ["kubectl exec pod-c -- getent hosts api.github.com.   # one name, two questions"],
  },
});
