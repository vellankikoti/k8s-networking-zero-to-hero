// Lesson: a bodyguard for every Pod.  Linkerd encrypts the food court's calls (Module 11).
//
// Every output was captured on the course cluster on one run: the same waiter
// Pod's traffic sniffed before and after joining the mesh. Your IPs will differ.
Explorer.lesson({
  id: "service-mesh",
  title: "A bodyguard for every Pod (service mesh)",
  level: "LESSON 8",
  minutes: 7,
  intro: `
    <p class="lead">Inside the cluster, the customer sends the waiter an order with a secret token. Anyone who can sniff the waiter's cable can
    read it: Pod-to-Pod traffic is plain text by default.</p>
    <p>A <dfn data-g="mesh">service mesh</dfn> puts a small proxy next to every app. You'll read the secret off the wire, add Linkerd without
    changing a line of the apps, and try again: <b>0</b> secrets.</p>`,
  frames: [
    { x: 30, y: 30, w: 1140, h: 690, title: "namespace food-court", sub: "joining the mesh restarts the Pods, so their IPs differ before and after", kind: "cluster" },
    { x: 70, y: 220, w: 420, h: 330, title: "customer Pod", sub: "before 10.244.1.188 · after 10.244.2.76", kind: "node" },
    { x: 710, y: 220, w: 420, h: 330, title: "waiter Pod", sub: "before 10.244.2.154 · after 10.244.2.50", kind: "node" },
  ],
  things: {
    capp:   { x: 170, y: 330, icon: "pod", size: 46, label: "netshoot", sub: "the customer app" },
    cproxy: { x: 380, y: 430, chip: true, cls: "tunnel", label: "linkerd-proxy :4140" },
    ceth:   { x: 380, y: 515, chip: true, label: "eth0" },
    wapp:   { x: 1030, y: 330, icon: "pod", size: 46, label: "whoami :80", sub: "the waiter app" },
    wproxy: { x: 820, y: 430, chip: true, cls: "tunnel", label: "linkerd-proxy :4143" },
    weth:   { x: 820, y: 515, chip: true, label: "eth0" },
    bpf:    { x: 600, y: 600, chip: true, cls: "ebpf", label: "Cilium eBPF" },
    sniff:  { x: 1030, y: 600, chip: true, label: "🕵️ tcpdump on eth0" },
    ident:  { x: 600, y: 110, icon: "api", size: 40, virtual: true, label: "linkerd-identity", sub: "issues each proxy a certificate" },
  },
  edges: [
    ["capp", "cproxy", { via: [[170, 430]] }], ["cproxy", "ceth"], ["ceth", "bpf", { via: [[380, 600]] }], ["bpf", "weth", { via: [[820, 600]] }],
    ["weth", "wproxy"], ["wproxy", "wapp", { via: [[1030, 430]] }], ["weth", "sniff", { dash: true, via: [[1030, 515]] }],
    ["capp", "ceth", { via: [[170, 515]] }], ["weth", "wapp", { via: [[930, 515], [930, 330]] }],
    ["ident", "cproxy", { dash: true }], ["ident", "wproxy", { dash: true }],
  ],
  glossary: {
    mesh: ["service mesh", "A proxy next to every app (a sidecar) that handles the calls between apps: encryption, retries, metrics, access rules."],
    sidecar: ["sidecar", "An extra container in the same Pod. It shares the Pod's network namespace, so it can sit in the middle of the app's traffic."],
    mtls: ["mutual TLS", "Both sides prove who they are with certificates and encrypt everything. Linkerd issues one per ServiceAccount and rotates it every 24 hours."],
    init: ["linkerd-init", "Runs once when the Pod starts and adds redirect rules inside the Pod's namespace, so traffic goes through the proxy."],
    tap: ["tap", "linkerd viz tap: watch live requests as the proxies see them, including whether each one was encrypted (tls=true)."],
  },
  steps: [
    {
      title: "Before the mesh: one app talks to another",
      lead: "The customer calls the waiter's IP on port 80, in plain HTTP.",
      focus: [40, 160, 1120, 520],
      hl: ["capp", "ceth", "bpf", "weth", "wapp"],
      path: ["capp", "ceth", "bpf", "weth", "wapp"],
      tag: "GET / · Authorization: Bearer SECRET-PIZZA-TOKEN",
      cmd: ["kubectl -n food-court exec deploy/customer -- curl -s -o /dev/null -w '%{http_code}\\n' -H 'Authorization: Bearer SECRET-PIZZA-TOKEN' http://10.244.2.154/"],
      out: ["200", "200", "200"],
      body: `<p>No proxies yet: each Pod has one container. The request, header and all, crosses the node exactly as the app wrote it.</p>
        <p>(The proxies drawn on the map aren't there yet: in this step the traffic goes straight from app to app.)</p>`,
      go: { href: "/11-service-mesh-linkerd/", text: "Module 11: service mesh with Linkerd" },
    },
    {
      title: "Eavesdrop: the secret, in plain text",
      lead: "A tcpdump on the waiter's eth0 reads the token straight off the wire.",
      focus: [640, 160, 540, 520],
      hl: ["weth", "sniff", "wapp"],
      path: ["weth", "sniff"],
      tag: "SECRET-PIZZA-TOKEN",
      tone: "bad",
      body: `<p>A debug container shares the waiter Pod's network and runs tcpdump on <code>eth0</code>. The capture prints the request line and the
        <code>Authorization</code> header, token included. Anyone with access to a node, or to a compromised Pod with the right privileges,
        can do this.</p>`,
      real: [
        { kind: "TCPDUMP", title: "The waiter's eth0, before the mesh", cmd: "kubectl -n food-court debug <waiter> --profile=netadmin --image=nicolaka/netshoot --target=whoami -c sniff -- timeout 20 tcpdump -i eth0 -nn -A 'tcp port 80'",
          out: "07:20:58.198158 IP 10.244.1.188.36776 > 10.244.2.154.80: Flags [S], seq 2881214759, ...\n07:20:58.198173 IP 10.244.2.154.80 > 10.244.1.188.36776: Flags [S.], ...\n07:20:58.198313 IP 10.244.1.188.36776 > 10.244.2.154.80: Flags [P.], seq 1:119, ... length 118: HTTP: GET / HTTP/1.1\n6..PGET / HTTP/1.1\nAuthorization: Bearer SECRET-PIZZA-TOKEN",
          rows: [["> 10.244.2.154.80", "Straight to the app's port 80."], ["Authorization: Bearer SECRET-PIZZA-TOKEN", "The secret, readable by anyone on the wire."]] },
      ],
      remember: "Pod-to-Pod traffic is plain text unless something encrypts it.",
    },
    {
      title: "Join the mesh: a proxy in every Pod",
      lead: "One annotation and a restart. The apps don't change.",
      focus: [40, 40, 1120, 560],
      hl: ["cproxy", "wproxy", "ident"],
      cmd: ["kubectl annotate ns food-court linkerd.io/inject=enabled", "kubectl -n food-court rollout restart deploy", "kubectl -n food-court get pods"],
      out: ["chef-6669866b9f-4cdxj        2/2   Running", "customer-646bc869bc-zjchp    2/2   Running", "waiter-6fbd87659c-dpm8l      2/2   Running", "waiter-6fbd87659c-gcgcn      2/2   Running", "waiter-v2-79667dcd9d-h5zxx   2/2   Running"],
      body: `<p>With the namespace annotated, Linkerd adds two containers to every new Pod: <dfn data-g="init">linkerd-init</dfn> and the
        <code>linkerd-proxy</code> <dfn data-g="sidecar">sidecar</dfn>. <b>2/2</b> means the app plus its proxy.</p>
        <p>Each proxy gets a certificate from <b>linkerd-identity</b> for its Pod's ServiceAccount: that's its ID badge.</p>`,
      real: [
        { kind: "TERMINAL", title: "What's inside a waiter Pod now", cmd: "kubectl -n food-court get pod -l app=waiter,version=v1 -o jsonpath='{.items[0].spec.initContainers[*].name}{\"\\n\"}{.items[0].spec.containers[*].name}'",
          out: "linkerd-init linkerd-proxy\nwhoami",
          rows: [["linkerd-init", "Runs once at startup: sets up the redirect rules."], ["linkerd-proxy", "The sidecar (started as a long-running init container so it's ready before the app)."], ["whoami", "The waiter app, unchanged."]] },
      ],
      why: `<b>Why does this fix in Module 11 wait for the old Pods to go?</b> The restart creates new, meshed Pods while the old ones are still shutting
        down. A step that picks "the first waiter Pod" could pick a dying one. So the module waits until every un-meshed Pod is gone.`,
    },
    {
      title: "How the proxy gets in the middle",
      lead: "All containers in a Pod share one network. Redirect rules do the rest.",
      focus: [40, 160, 1120, 520],
      hl: ["capp", "cproxy", "wproxy", "wapp"],
      path: ["capp", "cproxy", "ceth", "bpf", "weth", "wproxy", "wapp"],
      tag: "app → :4140 → mTLS → :4143 → app",
      tone: "virtual",
      body: `<p>linkerd-init's rules live inside each Pod's network namespace (Module 02: all containers share it):</p>
        <ul><li>Anything the <b>customer app sends</b> is redirected to its proxy on <b>4140</b>.</li>
        <li>Anything <b>arriving for the waiter</b> is redirected to its proxy on <b>4143</b>.</li></ul>
        <p>So the customer's request goes app → its proxy → over the network to the waiter's proxy on 4143 → the waiter app on localhost:80. The apps
        never know.</p>`,
    },
    {
      title: "Eavesdrop again: 0 secrets",
      lead: "Same sniff, same request. Now it's port 4143 and unreadable bytes.",
      focus: [640, 160, 540, 520],
      hl: ["weth", "sniff", "wproxy"],
      path: ["weth", "sniff"],
      tag: "TLS: ...$...x.k...",
      tone: "ok",
      cmd: ["kubectl -n food-court exec deploy/customer -c netshoot -- curl -s -o /dev/null -w '%{http_code}\\n' -H 'Authorization: Bearer SECRET-PIZZA-TOKEN' http://10.244.2.50/", "kubectl -n food-court logs <waiter> -c tls | grep -a SECRET | wc -l"],
      out: ["200", "200", "200", "0"],
      body: `<p>The connection now goes to the waiter's proxy on <b>4143</b>, and the payload is TLS-encrypted. The capture contains <b>0</b> lines
        with the token. The waiter app still gets the header: its own proxy decrypts the request locally, inside the Pod.</p>
        <p>That's <dfn data-g="mtls">mutual TLS</dfn>: both proxies proved who they are, and you wrote zero code.</p>`,
      real: [
        { kind: "TCPDUMP", title: "The waiter's eth0, after the mesh", cmd: "kubectl -n food-court debug <waiter> ... -c tls -- timeout 20 tcpdump -i eth0 -nn -A 'tcp port 4143 or tcp port 80'",
          out: "07:22:01.204851 IP 10.244.2.76.45282 > 10.244.2.50.4143: Flags [S], seq 1469735696, ...\n07:22:01.204866 IP 10.244.2.50.4143 > 10.244.2.76.45282: Flags [S.], ...\n07:22:01.204881 IP 10.244.2.76.45282 > 10.244.2.50.4143: Flags [.], ack 1, ...\n07:22:01.205058 IP 10.244.2.76.45282 > 10.244.2.50.4143: Flags [P.], seq 1:1515, ...\n\nSECRET lines: 0",
          rows: [["> 10.244.2.50.4143", "To the waiter's proxy, not the app's port 80."], ["seq 1:1515", "The TLS handshake and encrypted request: no readable header."], ["SECRET lines: 0", "The token is nowhere in the capture."]] },
      ],
      remember: "With a mesh, Pod-to-Pod calls are encrypted proxy to proxy, and the apps don't change.",
    },
    {
      title: "Proof from the proxies themselves",
      lead: "Every edge SECURED, every request tls=true.",
      focus: [40, 40, 1120, 560],
      hl: ["cproxy", "wproxy", "ident"],
      cmd: ["linkerd viz edges deploy -n food-court"],
      out: ["SRC          DST         SRC_NS        DST_NS       SECURED", "customer     waiter      food-court    food-court   √", "prometheus   chef        linkerd-viz   food-court   √", "prometheus   customer    linkerd-viz   food-court   √", "prometheus   waiter      linkerd-viz   food-court   √", "prometheus   waiter-v2   linkerd-viz   food-court   √"],
      body: `<p>Because every call goes through two proxies, Linkerd knows who called whom, whether it was encrypted, whether it succeeded and how long it
        took, for every app, with no code changes. <dfn data-g="tap">tap</dfn> shows single requests live.</p>`,
      real: [
        { kind: "LINKERD", title: "Golden metrics per app", cmd: "linkerd viz stat deploy -n food-court",
          out: "NAME        MESHED   SUCCESS      RPS   LATENCY_P50   LATENCY_P95   LATENCY_P99   TCP_CONN\nchef           2/2   100.00%   0.6rps           1ms           1ms           1ms          2\ncustomer       1/1   100.00%   0.3rps           1ms           1ms           1ms          1\nwaiter         2/2   100.00%   1.1rps           1ms           1ms           1ms          6\nwaiter-v2      1/1   100.00%   0.3rps           1ms           1ms           1ms          1" },
        { kind: "LINKERD", title: "One request, live, as the waiter's proxy saw it", cmd: "linkerd viz tap deploy/waiter -n food-court",
          out: "req id=1:0 proxy=in  src=10.244.2.76:46546 dst=10.244.2.50:80 tls=true :method=GET :authority=waiter :path=/\nrsp id=1:0 proxy=in  src=10.244.2.76:46546 dst=10.244.2.50:80 tls=true :status=200 latency=342µs\nend id=1:0 proxy=in  src=10.244.2.76:46546 dst=10.244.2.50:80 tls=true duration=39µs response-length=0B",
          rows: [["proxy=in", "Seen by the waiter's inbound proxy."], ["tls=true", "This request arrived encrypted."], ["dst=…:80", "The proxy hands it to the app on port 80, inside the Pod."]] },
        { kind: "RADAR", title: "Radar's map of the meshed waiter: only proxy ports on the wire (last 1 minute)", cmd: "./scripts/visual-lab.sh up   # then Live Traffic, focus food-court/waiter", img: "radar/l8-traffic.png",
          rows: [["customer → waiter :4143 · 28", "The customer's calls arrive at the waiter's proxy, never at port 80."], [":4190 · 21", "The proxy's control port, used by linkerd viz tap (the flow table shows the tap Pod)."], [":4191 · 18", "The proxy's metrics port, scraped by Linkerd's Prometheus."]] },
      ],
      go: { href: "/11-service-mesh-linkerd/", text: "Module 11: canaries, retries, authorization" },
    },
  ],
  end: {
    title: "You gave every Pod a bodyguard",
    html: `<ol>
      <li><b>Pod-to-Pod traffic is plain text by default</b>: a sniffer reads the token.</li>
      <li><b>One annotation</b> adds linkerd-init and a linkerd-proxy sidecar to every Pod; the apps don't change.</li>
      <li><b>Redirect rules</b> in the Pod's shared namespace send traffic through the proxies (4140 out, 4143 in).</li>
      <li><b>Proxy to proxy is mutual TLS</b>: the same sniff finds 0 secrets.</li>
      <li><b>The proxies report everything</b>: success rates, latency, SECURED edges, live tap.</li></ol>
      <p>Mesh and CNI work together: Cilium still moves the packets and enforces network policy (Module 09); Linkerd adds identity and encryption
      between apps. <a href="/11-service-mesh-linkerd/">Module 11</a> goes on to canaries, retries, timeouts and authorization.</p>`,
    cmd: ["linkerd viz edges deploy -n food-court"],
  },
});
