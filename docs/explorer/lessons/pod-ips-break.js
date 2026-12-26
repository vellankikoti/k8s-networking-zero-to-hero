// Lesson: why Pod IPs break.  The pizza-shop saved a kitchen Pod's IP. Then that Pod was replaced.
//
// Every number and output was captured on the course cluster on one run
// (Module 04's apps). Your IPs and names will differ.
Explorer.lesson({
  id: "pod-ips-break",
  title: "The shop that saved a phone number (why Pod IPs break)",
  level: "LESSON 7",
  minutes: 6,
  intro: `
    <p class="lead">The pizza-shop orders from the kitchen every second. Someone configured it with the kitchen Pod's <b>IP address</b>,
    because that's what <code>kubectl get pods -o wide</code> showed. It works perfectly. For a while.</p>
    <p>Then Kubernetes replaces that kitchen Pod, as it does all the time, and the shop starts shouting into an empty room. Watch it break,
    see exactly where the packets die, and fix it with one word.</p>`,
  frames: [
    { x: 30, y: 30, w: 1140, h: 690, title: "kind cluster · namespace default", kind: "cluster" },
    { x: 60, y: 200, w: 700, h: 420, title: "worker2", sub: "172.18.0.4 · Pods get 10.244.1.0/24", kind: "node" },
    { x: 800, y: 200, w: 340, h: 420, title: "worker", sub: "172.18.0.2 · Pods get 10.244.2.0/24", kind: "node" },
  ],
  things: {
    shop:  { x: 160, y: 320, icon: "pod", label: "pizza-shop", sub: "10.244.1.107" },
    conf:  { x: 160, y: 470, chip: true, label: "KITCHEN_URL=http://10.244.1.113" },
    bpf:   { x: 420, y: 470, chip: true, cls: "ebpf", label: "Cilium eBPF" },
    ghost: { x: 390, y: 320, icon: "pod", label: "kitchen-6hqnl", sub: "10.244.1.113" },
    newk:  { x: 560, y: 320, icon: "pod", label: "kitchen-6zclq", sub: "10.244.1.124 (new)" },
    k2:    { x: 690, y: 320, icon: "pod", label: "kitchen-8nmkh", sub: "10.244.1.56" },
    k3:    { x: 970, y: 320, icon: "pod", label: "kitchen-rst57", sub: "10.244.2.185" },
    deploy:{ x: 760, y: 112, icon: "deploy", size: 40, virtual: true, label: "Deployment kitchen", sub: "keeps 3 Pods running" },
    svc:   { x: 420, y: 112, icon: "svc", size: 40, virtual: true, label: "Service kitchen", sub: "the name that stays" },
  },
  edges: [
    ["shop", "conf", { dash: true }], ["shop", "bpf", { via: [[280, 320], [280, 470]] }], ["bpf", "ghost"], ["bpf", "newk"], ["bpf", "k2"],
    ["bpf", "k3", { via: [[970, 470]] }],
    ["deploy", "ghost", { dash: true }], ["deploy", "newk", { dash: true }], ["deploy", "k2", { dash: true }], ["deploy", "k3", { dash: true }],
    ["shop", "svc", { dash: true, via: [[160, 112]] }], ["svc", "newk", { dash: true }], ["svc", "k2", { dash: true }], ["svc", "k3", { dash: true }],
  ],
  glossary: {
    replace: ["replaced, not repaired", "Kubernetes never fixes a Pod in place. It deletes it and starts a new one, with a new name and usually a new IP."],
    deploy: ["Deployment", "Keeps a number of identical Pods running. Delete one and it creates a replacement within seconds."],
    stale: ["stale or unroutable IP", "Cilium's drop reason when a packet is addressed to a Pod IP that no Pod on that node has (any more)."],
    world: ["world", "Cilium's label for an address that isn't any known Pod or node. A dead Pod's IP becomes 'world'."],
    svc: ["Service", "A stable name and virtual IP in front of a changing set of Pods."],
    eps: ["EndpointSlice", "The live list of Pod IPs behind a Service, updated the moment Pods come and go."],
  },
  steps: [
    {
      title: "The shop saves a phone number",
      lead: "KITCHEN_URL is set to one kitchen Pod's IP: 10.244.1.113.",
      focus: [40, 160, 760, 460],
      hl: ["shop", "conf", "ghost"],
      path: ["shop", "bpf", "ghost"],
      tag: "GET http://10.244.1.113/",
      tone: "ok",
      cmd: ["kubectl set env deploy/pizza-shop KITCHEN_URL=http://10.244.1.113", "kubectl logs deploy/pizza-shop --tail=3"],
      out: ["✅ 07:13:03 order cooked by kitchen-59dcddf65b-6hqnl", "✅ 07:13:04 order cooked by kitchen-59dcddf65b-6hqnl", "✅ 07:13:05 order cooked by kitchen-59dcddf65b-6hqnl"],
      body: `<p>Every order goes to the same Pod, <b>kitchen-6hqnl</b>. Of the three kitchen Pods, the other two get nothing. The shop has
        hard-coded a phone number instead of calling the restaurant's main line.</p>
        <p>Nothing looks wrong. Tests pass. This is the most dangerous kind of bug: the one that waits.</p>`,
      go: { href: "/04-why-pod-ips-break/", text: "Module 04: why Pod IPs break" },
    },
    {
      title: "A kitchen Pod is replaced",
      lead: "Kubernetes doesn't repair Pods. It replaces them, with a new IP.",
      focus: [40, 40, 1120, 600],
      hl: ["ghost", "newk", "deploy"],
      cmd: ["kubectl delete pod kitchen-59dcddf65b-6hqnl", "kubectl get pod -l app=kitchen -o wide"],
      out: ["pod \"kitchen-59dcddf65b-6hqnl\" deleted", "kitchen-59dcddf65b-6zclq   Running   10.244.1.124   k8s-networking-worker2", "kitchen-59dcddf65b-8nmkh   Running   10.244.1.56    k8s-networking-worker2", "kitchen-59dcddf65b-rst57   Running   10.244.2.185   k8s-networking-worker"],
      body: `<p>Here we delete it by hand, at 07:13:05. In real life it happens on every deploy, every node drain, every crash, every scale-down. The
        <dfn data-g="deploy">Deployment</dfn> notices one Pod is missing and creates <b>kitchen-6zclq</b>.</p>
        <p>The new Pod gets a new address: <b>10.244.1.124</b>. Nobody owns 10.244.1.113 any more. Pods are <dfn data-g="replace">replaced,
        not repaired</dfn>.</p>`,
      real: [
        { kind: "TERMINAL", title: "The kitchens after the replacement", cmd: "kubectl get pod -l app=kitchen -o wide",
          out: "NAME                       STATUS    IP             NODE\nkitchen-59dcddf65b-6zclq   Running   10.244.1.124   k8s-networking-worker2\nkitchen-59dcddf65b-8nmkh   Running   10.244.1.56    k8s-networking-worker2\nkitchen-59dcddf65b-rst57   Running   10.244.2.185   k8s-networking-worker",
          rows: [["kitchen-6zclq 10.244.1.124", "The replacement: new name, new IP."], ["10.244.1.113", "Gone. Still written in the shop's config."]] },
      ],
      remember: "Pods are replaced, not repaired. A Pod's IP lives exactly as long as the Pod.",
    },
    {
      title: "The shop calls a ghost",
      lead: "Every order now goes to an address nobody has. Cilium drops it.",
      focus: [40, 160, 760, 460],
      hl: ["shop", "conf", "bpf", "ghost"],
      path: ["shop", "bpf"],
      tag: "SYN → 10.244.1.113 (nobody)",
      tone: "bad",
      cmd: ["kubectl logs deploy/pizza-shop --tail=4"],
      out: ["❌ 07:13:08 kitchen unreachable at http://10.244.1.113", "❌ 07:13:11 kitchen unreachable at http://10.244.1.113", "❌ 07:13:14 kitchen unreachable at http://10.244.1.113", "❌ 07:13:17 kitchen unreachable at http://10.244.1.113"],
      body: `<p>Three seconds after the delete, orders start failing. The SYN leaves the shop and reaches Cilium's eBPF program, which looks up
        10.244.1.113: it's in this node's range, but no Pod has it. Cilium drops the packet with the reason
        <dfn data-g="stale">stale or unroutable IP</dfn>, and labels the destination <dfn data-g="world">world</dfn>: not a Pod, not a node,
        just an address.</p>
        <p>The shop hears nothing, retries one second later, times out, and logs <b>kitchen unreachable</b>. Two perfectly healthy kitchens sit
        idle a few metres away.</p>`,
      real: [
        { kind: "HUBBLE", title: "Dropped right next to the shop, with the reason", cmd: "hubble observe --verdict DROPPED --from-label app=pizza-shop --print-node-name",
          out: "07:13:12.438 [k8s-networking-worker2]: default/pizza-shop-644779db64-dgdg9:44376 (ID:57256) <> 10.244.1.113:80 (world) Stale or unroutable IP DROPPED (TCP Flags: SYN)\n07:13:13.440 [k8s-networking-worker2]: default/pizza-shop-644779db64-dgdg9:44376 (ID:57256) <> 10.244.1.113:80 (world) Stale or unroutable IP DROPPED (TCP Flags: SYN)",
          rows: [["10.244.1.113:80 (world)", "The dead Pod's IP: Cilium no longer knows it as any Pod."], ["Stale or unroutable IP", "The drop reason."], [":44376 twice, 1 s apart", "TCP retrying the same connection."]] },
        { kind: "CONSOLE", title: "The live network console's version", cmd: "./scripts/watch-traffic.sh --label app=pizza-shop",
          out: "07:13:42  📦 pizza-shop-dgdg9 ─▶ 👻 nobody at 10.244.1.113 (no Pod has this IP now) :80   🚫 DROPPED: stale or unroutable ip\n07:13:45  📦 pizza-shop-dgdg9 ─▶ 👻 nobody at 10.244.1.113 (no Pod has this IP now) :80     🔌 connecting\n07:13:45  📦 pizza-shop-dgdg9 ─▶ 👻 nobody at 10.244.1.113 (no Pod has this IP now) :80   🚫 DROPPED: stale or unroutable ip" },
        { kind: "RADAR", title: "Radar's live traffic map, focused on the shop, last 1 minute", cmd: "./scripts/visual-lab.sh up   # then Live Traffic, focus default/pizza-shop", img: "radar/l7-broken.png",
          rows: [["pizza-shop → kitchen · 55", "The orders that worked, before the delete."], ["pizza-shop → 'HTTP · Web' :80 · 20 (grey dashes)", "The ghost: Radar can't name 10.244.1.113 either, so it guesses an outside web server from port 80."], ["flow table: → world · Dropped", "The failed orders, as Hubble recorded them."]] },
      ],
      why: `<b>Why doesn't Cilium send it to one of the other kitchens?</b> Because nothing told it to. An IP address means "this one Pod". Only a
        <i>Service</i> means "any healthy Pod of the kitchen". The network did exactly what the shop asked.`,
      remember: "A dead Pod's IP leads nowhere. Hubble calls it 'stale or unroutable'; your app calls it a timeout.",
    },
    {
      title: "The fix: call the restaurant, not the cook",
      lead: "KITCHEN_URL=http://kitchen. One word.",
      focus: [40, 40, 1120, 600],
      hl: ["shop", "svc", "newk", "k2", "k3"],
      path: ["shop", "svc", "k3"],
      tag: "GET http://kitchen/",
      tone: "virtual",
      cmd: ["kubectl set env deploy/pizza-shop KITCHEN_URL=http://kitchen", "kubectl logs deploy/pizza-shop --tail=6"],
      out: ["✅ 07:14:01 order cooked by kitchen-59dcddf65b-6zclq", "✅ 07:14:02 order cooked by kitchen-59dcddf65b-8nmkh", "✅ 07:14:03 order cooked by kitchen-59dcddf65b-8nmkh", "✅ 07:14:04 order cooked by kitchen-59dcddf65b-6zclq", "✅ 07:14:05 order cooked by kitchen-59dcddf65b-6zclq", "✅ 07:14:06 order cooked by kitchen-59dcddf65b-rst57"],
      body: `<p>Point the shop at the <dfn data-g="svc">Service</dfn> name. Orders flow again, and now they're spread over <b>all three</b>
        kitchens, including the new one, kitchen-6zclq, which the shop has never heard of.</p>
        <p>The name resolves to the Service's IP, and Cilium picks a current Pod from the Service's <dfn data-g="eps">EndpointSlice</dfn> for every
        connection. When a Pod is replaced, the list changes within seconds; the shop's config never has to.</p>`,
      real: [
        { kind: "RADAR", title: "Radar after the fix: one clean edge to the kitchen, last 1 minute", cmd: "./scripts/visual-lab.sh up   # then Live Traffic, focus default/pizza-shop", img: "radar/l7-fixed.png",
          rows: [["pizza-shop → kitchen · 389", "Every order reached a kitchen Pod. No ghost."], ["flow table: → kitchen-6zclq, Forwarded", "Including the replacement Pod, by name."]] },
      ],
      remember: "Never put a Pod IP in config. Use the Service name; the Service keeps track of the Pods.",
      go: { href: "/05-services/", text: "Module 05: Services, hands on" },
    },
    {
      title: "Why the name keeps working",
      lead: "Name → Service IP → a live list of Pods, updated as they change.",
      focus: [0, 0, 1200, 760],
      hl: ["svc", "deploy", "newk", "k2", "k3"],
      body: `<p>Three layers, each fixing the one below:</p>
        <ol><li><b>Pods</b> come and go with new IPs (that's normal).</li>
        <li>The <b>Deployment</b> keeps the right number of them running.</li>
        <li>The <b>Service</b> gives them one name and one virtual IP, and its EndpointSlice always lists the Pods that exist right now.</li></ol>
        <p>Lesson 1 follows a request through that Service hop by hop, including the moment Cilium swaps the Service IP for a real Pod's.</p>`,
      go: { href: "?lesson=request-journey", text: "Lesson 1: one request, end to end" },
    },
  ],
  end: {
    title: "You broke it, saw why, and fixed it for good",
    html: `<ol>
      <li><b>A Pod's IP lives as long as the Pod.</b> Pods are replaced, not repaired.</li>
      <li><b>A hard-coded Pod IP works until the first replacement</b>, then leads nowhere.</li>
      <li><b>Cilium drops packets to a dead Pod IP</b> as "stale or unroutable IP"; the app just sees timeouts.</li>
      <li><b>Call the Service name.</b> It tracks the live Pods and spreads the load.</li></ol>
      <p>Hands on: <a href="/04-why-pod-ips-break/">Module 04</a> breaks it on your own cluster, and <a href="/05-services/">Module 05</a> fixes it.</p>`,
    cmd: ["kubectl set env deploy/pizza-shop KITCHEN_URL=http://kitchen"],
  },
});
