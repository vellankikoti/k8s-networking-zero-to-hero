// Lesson: one front door for many apps.  curl localhost:31211/menu/  (Emissary-ingress, Module 10)
//
// Every number and output was captured on the course cluster on one run, and the
// request followed here (17:00:27) is one real request seen by curl and Hubble.
Explorer.lesson({
  id: "ingress",
  title: "One front door for many apps (Ingress)",
  level: "LESSON 4",
  minutes: 8,
  intro: `
    <p class="lead">A NodePort gives <i>one</i> Service a door. Real systems have dozens of apps, and you want one address, one certificate,
    and rules like <code>/menu</code> → the menu app, <code>/orders</code> → the orders app. That's an <dfn data-g="gateway">API gateway</dfn>
    (an Ingress controller).</p>
    <p>You'll follow <code>curl localhost:31211/menu/</code> through <b>Emissary-ingress</b>, built on <b>Envoy</b>, and see the moment
    that surprises everyone: the gateway <b>ends your connection and starts a new one</b>.</p>`,
  frames: [
    { x: 30, y: 150, w: 1140, h: 560, title: "kind cluster · k8s-networking", kind: "cluster" },
    { x: 60, y: 240, w: 300, h: 380, title: "control-plane", sub: "eth0 172.18.0.4", kind: "node" },
    { x: 390, y: 240, w: 380, h: 380, title: "worker", sub: "eth0 172.18.0.2 · Pods 10.244.1.0/24", kind: "node" },
    { x: 800, y: 240, w: 340, h: 380, title: "worker2", sub: "eth0 172.18.0.3 · Pods 10.244.2.0/24", kind: "node" },
  ],
  things: {
    laptop:  { x: 110, y: 70, icon: "user", size: 46, label: "your laptop", sub: "curl localhost:31211/menu/" },
    svcGW:   { x: 380, y: 72, icon: "svc", size: 40, virtual: true, label: "emissary-ingress (LoadBalancer)", sub: "172.18.255.200 · 80:31211" },
    mapMenu: { x: 720, y: 72, icon: "ing", size: 40, virtual: true, label: "Mapping menu", sub: "/menu/ → menu-v1" },
    svcMenu: { x: 1010, y: 72, icon: "svc", size: 40, virtual: true, label: "Service menu-v1", sub: "10.96.154.176" },
    cpEth:   { x: 130, y: 560, chip: true, label: "eth0 :31211" },
    cpBpf:   { x: 210, y: 440, chip: true, cls: "ebpf", label: "Cilium eBPF" },
    cpVx:    { x: 290, y: 560, chip: true, cls: "tunnel", label: "cilium_vxlan" },
    gw1:     { x: 480, y: 330, icon: "pod", label: "emissary-647bg", sub: "Envoy · 10.244.1.218" },
    menu1:   { x: 680, y: 330, icon: "pod", label: "menu-v1-tb7bp", sub: "10.244.1.225" },
    lxcG:    { x: 480, y: 430, chip: true, label: "lxc" },
    lxcM:    { x: 680, y: 430, chip: true, label: "lxc" },
    wBpf:    { x: 580, y: 500, chip: true, cls: "ebpf", label: "Cilium eBPF" },
    wVx:     { x: 500, y: 570, chip: true, cls: "tunnel", label: "cilium_vxlan" },
    gw2:     { x: 880, y: 330, icon: "pod", label: "emissary-wjds7", sub: "10.244.2.193" },
    menu2:   { x: 1050, y: 330, icon: "pod", label: "menu-v1-ttlc5", sub: "10.244.2.216" },
    w2Bpf:   { x: 965, y: 470, chip: true, cls: "ebpf", label: "Cilium eBPF" },
    w2Vx:    { x: 965, y: 560, chip: true, cls: "tunnel", label: "cilium_vxlan" },
    bridge:  { x: 600, y: 665, chip: true, label: "kind bridge · 172.18.0.0/16" },
  },
  edges: [
    ["laptop", "cpEth", { via: [[110, 200], [130, 200]] }], ["cpEth", "cpBpf"], ["cpBpf", "cpVx"],
    ["cpVx", "bridge", { via: [[290, 665]] }], ["bridge", "wVx", { via: [[500, 665]] }], ["bridge", "w2Vx", { via: [[965, 665]] }],
    ["wVx", "wBpf"], ["wBpf", "lxcG"], ["wBpf", "lxcM"], ["lxcG", "gw1"], ["lxcM", "menu1"],
    ["w2Vx", "w2Bpf"], ["w2Bpf", "gw2"], ["w2Bpf", "menu2"],
    ["svcGW", "gw1", { dash: true }], ["svcGW", "gw2", { dash: true }],
    ["gw1", "mapMenu", { dash: true }], ["mapMenu", "svcMenu", { dash: true }],
    ["svcMenu", "menu1", { dash: true, via: [[1010, 200], [680, 200]] }], ["svcMenu", "menu2", { dash: true }],
  ],
  glossary: {
    gateway: ["API gateway", "One entry point for many apps: it routes requests by host and path, and handles TLS, retries, timeouts and canaries."],
    envoy: ["Envoy", "A high-performance proxy. Emissary configures it from Kubernetes objects; Cilium and many service meshes use it too."],
    mapping: ["Mapping", "Emissary's routing object: requests matching this host and path prefix go to that Service."],
    listener: ["Listener", "Emissary's object for which port and protocol Envoy accepts (here HTTP on 8080)."],
    proxy: ["proxy", "A program that receives your connection, reads the request, and makes its own new connection to the destination."],
    xff: ["X-Forwarded-For", "A header proxies add so the app can learn who the original client was, since the connection now comes from the proxy."],
    nodeport: ["NodePort", "The same port on every node for one Service. Here 31211 leads to the Emissary Pods (Lesson 2)."],
  },
  steps: [
    {
      title: "Many apps, one door",
      lead: "One address and port for the whole pizza business.",
      focus: [20, 20, 1160, 640],
      hl: ["laptop", "svcGW", "mapMenu", "svcMenu"],
      cmd: ["curl localhost:31211/menu/"],
      body: `<p>The pizza business runs <code>menu-v1</code>, <code>menu-v2</code> and <code>orders</code>. Instead of one NodePort each, all traffic
        goes to <b>one</b> Service, <code>emissary-ingress</code>, whose Pods run <dfn data-g="envoy">Envoy</dfn>. Envoy decides where each
        request goes from rules you write as Kubernetes objects.</p>`,
      real: [
        { kind: "TERMINAL", title: "The front door: one LoadBalancer Service", cmd: "kubectl -n emissary get svc emissary-ingress",
          out: "NAME               TYPE           CLUSTER-IP      EXTERNAL-IP      PORT(S)\nemissary-ingress   LoadBalancer   10.96.112.103   172.18.255.200   80:31211/TCP,443:31443/TCP",
          rows: [["172.18.255.200", "An external IP from Cilium's LoadBalancer IP pool (Module 05)."], ["80:31211", "Also a NodePort, which kind maps to your laptop."]] },
        { kind: "TERMINAL", title: "The apps behind it", cmd: "kubectl -n pizza get pods -o wide",
          out: "NAME                       STATUS    IP             NODE\nmenu-v1-5bc9b899b8-tb7bp   Running   10.244.1.225   k8s-networking-worker\nmenu-v1-5bc9b899b8-ttlc5   Running   10.244.2.216   k8s-networking-worker2\nmenu-v2-7df946dcb9-m8tq2   Running   10.244.2.3     k8s-networking-worker2\norders-6c4d8c76f8-llzsw    Running   10.244.1.140   k8s-networking-worker\norders-6c4d8c76f8-rw5n2    Running   10.244.2.218   k8s-networking-worker2" },
      ],
      go: { href: "/10-ingress-emissary/", text: "Module 10: Ingress with Emissary" },
    },
    {
      title: "In through the NodePort, to a gateway Pod",
      lead: "Exactly Lesson 2: any node, SNAT, tunnel. The Pod picked is Envoy.",
      focus: [20, 20, 780, 690],
      hl: ["laptop", "cpEth", "cpBpf", "cpVx", "bridge", "wVx", "wBpf", "lxcG", "gw1"],
      path: ["laptop", "cpEth", "cpBpf", "cpVx", "bridge", "wVx", "wBpf", "lxcG", "gw1"],
      tag: "SYN → :31211 → emissary-647bg:8080",
      body: `<p>Port 31211 is a <dfn data-g="nodeport">NodePort</dfn>. The control-plane's eBPF picks one of the two Emissary Pods, here
        <b>emissary-647bg</b> on worker, rewrites the sender to 10.244.0.49 (SNAT), and tunnels the packet over.</p>
        <p>Envoy listens on <b>8080</b> inside the Pod (Service port 80 → 8080).</p>`,
      real: [
        { kind: "HUBBLE", title: "Leg 1 of this request: control-plane → tunnel → Envoy", cmd: "hubble observe -n emissary --port 8080 --print-node-name",
          out: "17:00:27.245 [k8s-networking-control-plane]: 10.244.0.49:33656 (world) -> emissary/emissary-ingress-8688867989-647bg:8080 (ID:48954) to-overlay FORWARDED (TCP Flags: SYN)\n17:00:27.245 [k8s-networking-worker]: 10.244.0.49:33656 (world) -> emissary/emissary-ingress-8688867989-647bg:8080 (ID:48954) to-endpoint FORWARDED (TCP Flags: SYN)",
          rows: [["(world) 10.244.0.49", "Your laptop's request after the NodePort's SNAT (Lesson 2)."], ["to-overlay → to-endpoint", "Into the tunnel on the control-plane, into Envoy's Pod on worker."]] },
      ],
    },
    {
      title: "Envoy reads the request",
      lead: "The path /menu/ matches a Mapping. That decides the destination.",
      focus: [380, 20, 800, 400],
      hl: ["gw1", "mapMenu", "svcMenu"],
      path: ["gw1", "mapMenu", "svcMenu"],
      tag: "GET /menu/ → menu-v1",
      tone: "virtual",
      body: `<p>Unlike Cilium in the earlier lessons, Envoy is a <dfn data-g="proxy">proxy</dfn>: it accepts the TCP connection itself and reads the
        HTTP request. <code>GET /menu/</code> matches the <dfn data-g="mapping">Mapping</dfn> <b>menu</b>: prefix <code>/menu/</code> →
        Service <code>menu-v1</code>. A <code>/orders/</code> request would match the <b>orders</b> Mapping instead.</p>
        <p>The purple path is that decision, made inside Envoy. No packet travels it.</p>`,
      real: [
        { kind: "RADAR", title: "Radar's topology of the pizza namespace (a later run)", cmd: "./scripts/visual-lab.sh up   # then Topology \u2192 namespace pizza", img: "radar/l4-topology.png",
          rows: [["3 Services → 3 Deployments → Pods", "The apps behind the front door."], ["no Mapping boxes", "Radar doesn't draw Emissary's Mapping objects (it knows Gateway API, Istio, Traefik and Contour routes), so the routing itself is only visible in Envoy, and in this lesson."]] },
        { kind: "TERMINAL", title: "The routing table, as Kubernetes objects", cmd: "kubectl get mappings -A; kubectl get listeners,hosts -A",
          out: "NAMESPACE   NAME     SOURCE PREFIX   DEST SERVICE\npizza       menu     /menu/          menu-v1.pizza:80\npizza       orders   /orders/        orders.pizza:80\n\nNAMESPACE   NAME                                      PORT   PROTOCOL\nemissary    listener.getambassador.io/http-listener   8080   HTTP\n\nNAMESPACE   NAME                             HOSTNAME\nemissary    host.getambassador.io/any-host   *",
          rows: [["Mapping", "Which path goes to which Service."], ["Listener 8080 HTTP", "What Envoy accepts."], ["Host *", "Accept any hostname, over plain HTTP."]] },
        { kind: "YAML", title: "10-ingress-emissary/manifests/02-mapping-basic.yaml (menu)", cmd: "",
          out: "apiVersion: getambassador.io/v3alpha1\nkind: Mapping\nmetadata:\n  name: menu\n  namespace: pizza\nspec:\n  hostname: \"*\"\n  prefix: /menu/\n  service: menu-v1.pizza:80" },
      ],
      remember: "A gateway reads the request (host, path, headers) before it decides where it goes.",
    },
    {
      title: "A brand-new connection",
      lead: "Envoy calls menu-v1 itself. Your connection ends at Envoy.",
      focus: [380, 230, 420, 440],
      hl: ["gw1", "lxcG", "wBpf", "lxcM", "menu1"],
      path: ["gw1", "lxcG", "wBpf", "lxcM", "menu1"],
      tag: "new SYN from 10.244.1.218",
      body: `<p>Envoy opens a <b>new</b> TCP connection from its own IP, <b>10.244.1.218</b>, to a menu-v1 Pod. Envoy picks the endpoint itself:
        <b>menu-v1-tb7bp</b>, on the same node, so this leg never enters a tunnel.</p>
        <p>Two connections now exist: laptop ↔ Envoy, and Envoy ↔ menu. Everything a gateway does (retries, timeouts, canaries, TLS) happens
        between those two.</p>`,
      real: [
        { kind: "RADAR", title: "Radar: Internet → Emissary → the apps (a later run of the same routes, last 1 minute)", cmd: "./scripts/visual-lab.sh up   # then Live Traffic, focus emissary/emissary-ingress", img: "radar/l4-traffic.png",
          rows: [["Internet → emissary-ingress · 2K", "Your curls, arriving through the NodePort (source: world)."], ["emissary-ingress → menu-v1 :80 · 85", "Envoy's own new connections to the menu (curl /menu/)."], ["emissary-ingress → orders :8080 · 168", "And to orders (curl /orders/get): one door, many apps."]] },
        { kind: "HUBBLE", title: "Leg 2 of the same request, 1 ms later, same node", cmd: "hubble observe --from-namespace emissary --to-namespace pizza --print-node-name",
          out: "17:00:27.246 [k8s-networking-worker]: emissary/emissary-ingress-8688867989-647bg:36062 (ID:48954) -> pizza/menu-v1-5bc9b899b8-tb7bp:80 (ID:62452) to-endpoint FORWARDED (TCP Flags: SYN)",
          rows: [["emissary-…-647bg:36062", "A new connection, from Envoy's Pod, from port 36062."], ["to-endpoint only", "Same node: no to-overlay, no tunnel."], ["17:00:27.246", "1 ms after leg 1 arrived."]] },
      ],
      why: `<b>Why does that matter?</b> Because every rule that sees "the caller" now sees Envoy. A NetworkPolicy on menu-v1 must allow the
        <i>gateway's</i> Pods, not your users. And the app's logs show the gateway's IP, unless it reads the headers in the next step.`,
    },
    {
      title: "What the app actually receives",
      lead: "A different path, a different sender, and some new headers.",
      focus: [380, 230, 420, 440],
      hl: ["menu1"],
      path: ["lxcM", "menu1"],
      tag: "GET / · Host: localhost:31211",
      cmd: ["curl -s localhost:31211/menu/"],
      out: ["Hostname: menu-v1-5bc9b899b8-tb7bp", "RemoteAddr: 10.244.1.218:36062", "GET / HTTP/1.1", "X-Envoy-Original-Path: /menu/", "X-Forwarded-For: 10.244.0.49"],
      body: `<p>The menu app echoes what it received:</p>
        <ul><li><b>GET /</b>, not /menu/: Emissary strips the matched prefix by default. <code>X-Envoy-Original-Path</code> keeps the original.</li>
        <li><b>RemoteAddr 10.244.1.218</b>: the gateway, port 36062, exactly the new connection Hubble saw.</li>
        <li><b><dfn data-g="xff">X-Forwarded-For</dfn>: 10.244.0.49</b>: the client as Envoy saw it. Not your laptop: the NodePort's SNAT already hid it
        (Lesson 2).</li></ul>`,
      real: [
        { kind: "APP", title: "The full request menu-v1 received (this exact request)", cmd: "curl -s localhost:31211/menu/",
          out: "Name: menu-v1 (classic margherita)\nHostname: menu-v1-5bc9b899b8-tb7bp\nIP: 10.244.1.225\nRemoteAddr: 10.244.1.218:36062\nGET / HTTP/1.1\nX-Envoy-Original-Path: /menu/\nX-Forwarded-For: 10.244.0.49",
          rows: [["RemoteAddr 10.244.1.218:36062", "Envoy's Pod and port: the second connection."], ["GET /", "The /menu/ prefix was rewritten to /."], ["X-Forwarded-For 10.244.0.49", "Who connected to Envoy (already SNATed by the NodePort)."]] },
        { kind: "APP", title: "Headers Envoy adds (from another request on the same route)", cmd: "curl -s localhost:31211/menu/",
          out: "X-Envoy-Expected-Rq-Timeout-Ms: 3000\nX-Envoy-External-Address: 10.244.0.49\nX-Envoy-Original-Path: /menu/\nX-Forwarded-For: 10.244.0.49\nX-Forwarded-Proto: http\nX-Request-Id: 99f739f9-ceac-4e1e-acb1-a0602911ded7",
          rows: [["X-Envoy-Expected-Rq-Timeout-Ms 3000", "This request's timeout: 3 s (Module 10 sets timeout_ms per route)."], ["X-Request-Id", "One ID per request, to follow it through logs."]] },
      ],
      remember: "Behind a gateway, the app sees the gateway's IP. The real client is in X-Forwarded-For.",
    },
    {
      title: "No route? Envoy answers 404",
      lead: "A path no Mapping matches never leaves the gateway.",
      focus: [20, 20, 780, 690],
      hl: ["gw1", "mapMenu"],
      path: ["laptop", "cpEth", "cpBpf", "cpVx", "bridge", "wVx", "wBpf", "lxcG", "gw1"],
      tag: "GET /nothing → 404",
      tone: "bad",
      cmd: ["curl -s -o /dev/null -w '%{http_code}' localhost:31211/nothing"],
      out: ["404"],
      body: `<p><code>/nothing</code> matches no Mapping, so Envoy itself answers <b>404</b>. No app was called; no second connection was made.
        When you debug a gateway, a 404 like this means "check your routes", not "the app is broken".</p>`,
      real: [
        { kind: "TERMINAL", title: "A path with no route", cmd: "curl -s -o /dev/null -w 'GET /nothing -> %{http_code}' localhost:31211/nothing",
          out: "GET /nothing -> 404" },
      ],
    },
    {
      title: "The reply, back through both connections",
      lead: "menu → Envoy, then Envoy → your laptop.",
      focus: [20, 20, 1160, 690],
      hl: ["menu1", "lxcM", "wBpf", "lxcG", "gw1", "wVx", "bridge", "cpVx", "cpBpf", "cpEth", "laptop"],
      path: ["menu1", "lxcM", "wBpf", "lxcG", "gw1", "lxcG", "wBpf", "wVx", "bridge", "cpVx", "cpBpf", "cpEth", "laptop"],
      tag: "200 OK",
      tone: "ok",
      body: `<p>The menu app answers Envoy on connection 2. Envoy copies the answer onto connection 1, back through the tunnel to the control-plane,
        which reverses its SNAT, and out to your laptop.</p>
        <p>From your side it looked like one request to one server. In fact you spoke to Envoy, and Envoy spoke to the app.</p>`,
    },
    {
      title: "Why put a gateway in front?",
      lead: "Because between those two connections, you can do a lot.",
      focus: [0, 0, 1200, 760],
      hl: [],
      body: `<p>Since Envoy holds both connections and reads every request, Module 10 uses it for:</p>
        <ul><li><b>Routing</b> by path, host and header (here <code>/menu/</code>, <code>/orders/</code>).</li>
        <li><b>Canary releases:</b> send 20% of <code>/menu/</code> to menu-v2 (Module 10's <code>weight: 20</code>).</li>
        <li><b>Timeouts and retries</b>, so one slow app doesn't hang your users.</li>
        <li><b>TLS</b>: HTTPS to Envoy, plain HTTP inside (with the Host-header gotcha you met in Module 10).</li>
        <li><b>CORS, circuit breaking, sticky sessions</b>, and the standard Kubernetes <code>Ingress</code> object.</li></ul>`,
      go: { href: "/10-ingress-emissary/", text: "Module 10: all 14 scenarios, hands on" },
    },
  ],
  end: {
    title: "You walked through the front door",
    html: `<ol>
      <li><b>One Service (a LoadBalancer/NodePort) leads to the gateway's Envoy Pods</b>, the same way as Lesson 2.</li>
      <li><b>Envoy is a proxy:</b> it ends your connection and reads the HTTP request.</li>
      <li><b>Mappings route by path</b> (and host and headers) to a Service.</li>
      <li><b>Envoy opens a new connection</b> to the app, from its own IP.</li>
      <li><b>The app sees the gateway's IP</b>; the original client is in X-Forwarded-For, and the original path in X-Envoy-Original-Path.</li>
      <li><b>No matching route → 404 from Envoy</b>, and no app is called.</li></ol>
      <p>Next stop: a <b>service mesh</b> (Module 11) puts an Envoy-like proxy next to <i>every</i> Pod, so every call, not just the front door,
      gets retries, mTLS and metrics.</p>`,
    cmd: ["curl localhost:31211/menu/   # now you know every hop"],
  },
});
