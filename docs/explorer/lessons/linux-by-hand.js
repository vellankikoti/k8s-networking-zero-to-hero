// Lesson: build a Pod network by hand, with plain Linux (Module 01).
//
// Every output was captured in Module 01's netlab container (nicolaka/netshoot,
// privileged) on one run. No Kubernetes involved: this is what it's made of.
Explorer.lesson({
  id: "linux-by-hand",
  title: "Build a Pod network by hand (plain Linux)",
  level: "LESSON 9",
  minutes: 7,
  intro: `
    <p class="lead">Before Kubernetes, before Cilium: every Pod network is made of four Linux building blocks. A
    <dfn data-g="netns">network namespace</dfn> (the apartment), a <dfn data-g="veth">veth pair</dfn> (the cable), a
    <dfn data-g="bridge">bridge</dfn> (the switch) and <dfn data-g="nat">NAT</dfn> (the switchboard to the outside world).</p>
    <p>You'll build all four by hand inside one Linux container, test each one, and then see which part of Kubernetes plays each role.</p>`,
  frames: [
    { x: 30, y: 30, w: 1140, h: 690, title: "netlab container (Linux) · eth0 172.17.0.2", kind: "cluster" },
    { x: 70, y: 150, w: 330, h: 260, title: "apartment pizza-a", sub: "network namespace", kind: "node" },
    { x: 800, y: 150, w: 330, h: 260, title: "apartment pizza-b", sub: "network namespace", kind: "node" },
  ],
  things: {
    a:     { x: 235, y: 250, icon: "pod", size: 46, label: "pizza-a", sub: "10.10.0.10" },
    vetha: { x: 235, y: 360, chip: true, label: "veth-a" },
    b:     { x: 965, y: 250, icon: "pod", size: 46, label: "pizza-b", sub: "10.10.0.20 · web server :8080" },
    vethb: { x: 965, y: 360, chip: true, label: "veth-b" },
    abr:   { x: 420, y: 500, chip: true, label: "veth-a-br" },
    bbr:   { x: 780, y: 500, chip: true, label: "veth-b-br" },
    br0:   { x: 600, y: 500, chip: true, cls: "tunnel", label: "br0 10.10.0.1", sub: "the switch, and the gateway" },
    nat:   { x: 600, y: 600, chip: true, cls: "ebpf", label: "iptables MASQUERADE" },
    eth0:  { x: 600, y: 680, chip: true, label: "eth0 172.17.0.2" },
    gw:    { x: 1000, y: 680, chip: true, label: "outside: 172.17.0.1" },
  },
  edges: [
    ["a", "vetha"], ["b", "vethb"], ["vetha", "vethb", { dash: true }],
    ["vetha", "abr", { via: [[235, 500]] }], ["abr", "br0"], ["br0", "bbr"], ["bbr", "vethb", { via: [[965, 500]] }],
    ["br0", "nat"], ["nat", "eth0"], ["eth0", "gw"],
  ],
  glossary: {
    netns: ["network namespace", "A private copy of the network stack: its own interfaces, IPs, routes and firewall. A Pod is (mostly) one of these."],
    veth: ["veth pair", "A virtual cable with two ends. Whatever goes in one end comes out the other, even across namespaces."],
    bridge: ["bridge", "A virtual switch inside Linux. Plug cable ends into it and everything on it can talk at layer 2."],
    nat: ["NAT", "Rewriting addresses. MASQUERADE replaces a private source IP with the machine's own as packets leave."],
    arp: ["ARP / neighbour table", "How a machine learns which MAC address belongs to an IP on its own network."],
    gateway: ["gateway", "The address you send packets to when the destination isn't on your own network: the default route."],
  },
  steps: [
    {
      title: "Your Linux lab",
      lead: "One container with one network card and one route out.",
      focus: [20, 20, 1160, 720],
      hl: ["eth0", "gw"],
      cmd: ["ip -br addr", "ip route"],
      out: ["lo               UNKNOWN        127.0.0.1/8", "eth0@if19        UP             172.17.0.2/16", "default via 172.17.0.1 dev eth0", "172.17.0.0/16 dev eth0 proto kernel scope link src 172.17.0.2"],
      body: `<p>Module 01 starts a privileged <code>nicolaka/netshoot</code> container called <b>netlab</b>: a Linux box you can break freely. It has one
        network card, <code>eth0</code> (172.17.0.2), and one <dfn data-g="gateway">gateway</dfn> to the outside, 172.17.0.1.</p>
        <p>Everything below is built inside it, with the <code>ip</code> command.</p>`,
      go: { href: "/01-linux-networking/", text: "Module 01: Linux networking by hand" },
    },
    {
      title: "Two apartments",
      lead: "A new network namespace has nothing: not even a working loopback.",
      focus: [20, 100, 1160, 360],
      hl: ["a", "b"],
      cmd: ["ip netns add pizza-a", "ip netns add pizza-b", "ip netns exec pizza-a ip -br addr", "ip netns exec pizza-a ping -c1 8.8.8.8"],
      out: ["lo               DOWN", "ping: connect: Network unreachable"],
      body: `<p><code>ip netns add</code> creates a <dfn data-g="netns">network namespace</dfn>: a brand-new, empty network stack. Inside pizza-a there's
        only <code>lo</code>, and it's down. No address, no route: <b>Network unreachable</b>.</p>
        <p>That's exactly the state a Pod starts in, before its CNI plugin runs (Lesson 5).</p>`,
    },
    {
      title: "A cable between them",
      lead: "A veth pair: one end in each apartment, same subnet, and they can talk.",
      focus: [20, 100, 1160, 360],
      hl: ["a", "vetha", "vethb", "b"],
      path: ["a", "vetha", "vethb", "b"],
      tag: "ping 10.10.0.20",
      tone: "ok",
      cmd: ["ip link add veth-a type veth peer name veth-b", "ip link set veth-a netns pizza-a", "ip link set veth-b netns pizza-b", "ip netns exec pizza-a ip addr add 10.10.0.10/24 dev veth-a", "ip netns exec pizza-b ip addr add 10.10.0.20/24 dev veth-b", "ip netns exec pizza-a ping -c2 10.10.0.20"],
      out: ["64 bytes from 10.10.0.20: icmp_seq=1 ttl=64 time=0.127 ms", "64 bytes from 10.10.0.20: icmp_seq=2 ttl=64 time=0.032 ms", "2 packets transmitted, 2 received, 0% packet loss"],
      body: `<p>A <dfn data-g="veth">veth pair</dfn> is created as two linked interfaces; then each end is moved into a different namespace and given an
        address on 10.10.0.0/24. Switch them on, and pizza-a reaches pizza-b.</p>
        <p>pizza-a learned pizza-b's MAC address through <dfn data-g="arp">ARP</dfn>, and the cable's two ends point at each other by number.</p>`,
      real: [
        { kind: "TERMINAL", title: "The neighbour table, and the other end of the cable", cmd: "ip netns exec pizza-a ip neigh; ip netns exec pizza-b ip link show veth-b",
          out: "10.10.0.20 dev veth-a lladdr ee:63:20:7d:f5:9d REACHABLE\n3: veth-b@if4: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc noqueue state UP ...\n    link/ether ee:63:20:7d:f5:9d brd ff:ff:ff:ff:ff:ff link-netns pizza-a",
          rows: [["lladdr ee:63:20:7d:f5:9d", "pizza-b's MAC, learned by ARP."], ["veth-b@if4 … link-netns pizza-a", "This end's partner is interface 4, in namespace pizza-a."]] },
      ],
      remember: "A namespace is an apartment; a veth pair is the cable between two of them.",
    },
    {
      title: "A server in one apartment",
      lead: "pizza-b listens on 8080. pizza-a can't even see that port exists.",
      focus: [20, 100, 1160, 360],
      hl: ["a", "b"],
      path: ["a", "vetha", "vethb", "b"],
      tag: "GET :8080/index.html",
      tone: "ok",
      cmd: ["ip netns exec pizza-a curl -s http://10.10.0.20:8080/index.html", "ip netns exec pizza-b ss -ltn", "ip netns exec pizza-a ss -ltn"],
      out: ["hello from pizza-b", "State  Recv-Q Send-Q Local Address:Port Peer Address:Port", "LISTEN 0      5            0.0.0.0:8080      0.0.0.0:*", "State Recv-Q Send-Q Local Address:Port Peer Address:Port"],
      body: `<p>A Python web server runs inside pizza-b. pizza-a fetches the page over the cable. But <code>ss -ltn</code> in pizza-a lists
        <b>nothing</b> listening: ports belong to a namespace.</p>
        <p>That's why every Pod can run its web server on port 80 without clashing with the others.</p>`,
    },
    {
      title: "A switch, so many can talk",
      lead: "A bridge with one cable per apartment.",
      focus: [20, 100, 1160, 480],
      hl: ["vetha", "abr", "br0", "bbr", "vethb"],
      path: ["a", "vetha", "abr", "br0", "bbr", "vethb", "b"],
      tag: "via br0",
      tone: "ok",
      cmd: ["ip link add br0 type bridge && ip link set br0 up", "ip link add veth-a type veth peer name veth-a-br && ip link set veth-a netns pizza-a && ip link set veth-a-br master br0 up", "ip link add veth-b type veth peer name veth-b-br && ip link set veth-b netns pizza-b && ip link set veth-b-br master br0 up", "ip netns exec pizza-a ping -c2 10.10.0.20", "bridge link"],
      out: ["2 packets transmitted, 2 received, 0% packet loss", "6: veth-a-br@if7: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 master br0 state forwarding priority 32 cost 2", "8: veth-b-br@if9: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 master br0 state forwarding priority 32 cost 2"],
      body: `<p>A direct cable only joins two apartments. A <dfn data-g="bridge">bridge</dfn> joins any number: each apartment gets its own cable, and the
        outer end of every cable is plugged into <code>br0</code> (<code>master br0</code>).</p>
        <p>Your kind cluster is built the same way one level up: the three node containers are plugged into Docker's <code>kind</code> bridge.</p>`,
      real: [
        { kind: "EDGESHARK", title: "Edgeshark drawing a hand-made cable (pizza-a ↔ pizza-b, from an earlier run)", cmd: "./scripts/visual-lab.sh up   # then the Wiring tab, refresh, filter 'pizza'", img: "../docs/images/live/edgeshark-module01-cable.png",
          rows: [["two boxes", "The two namespaces, found by Edgeshark through their bind mounts in /run/netns."], ["green line veth-a ↔ veth-b", "The cable, drawn because each end names the other."]] },
      ],
    },
    {
      title: "A gateway out of the street",
      lead: "Give the bridge an address and make it every apartment's default route.",
      focus: [20, 100, 1160, 480],
      hl: ["a", "br0"],
      path: ["a", "vetha", "abr", "br0"],
      tag: "ping 10.10.0.1",
      tone: "ok",
      cmd: ["ip addr add 10.10.0.1/24 dev br0", "ip netns exec pizza-a ip route add default via 10.10.0.1", "ip netns exec pizza-a ping -c1 10.10.0.1"],
      out: ["64 bytes from 10.10.0.1: icmp_seq=1 ttl=64 time=0.125 ms", "1 packets transmitted, 1 received, 0% packet loss"],
      body: `<p>Until now pizza-a's only route was its own street, 10.10.0.0/24. Give <code>br0</code> the address 10.10.0.1 and add a default route
        through it: anything for elsewhere now goes to the bridge, the <dfn data-g="gateway">gateway</dfn>.</p>
        <p>In Cilium, every Pod has exactly this: a default route to the node's <code>cilium_host</code> address (Lesson 1, step 5).</p>`,
    },
    {
      title: "NAT: one main number for everyone",
      lead: "Packets leave with the container's own address, and come back.",
      focus: [20, 100, 1160, 640],
      hl: ["a", "br0", "nat", "eth0", "gw"],
      path: ["a", "vetha", "abr", "br0", "nat", "eth0", "gw"],
      tag: "10.10.0.10 → 172.17.0.2",
      tone: "ok",
      cmd: ["sysctl -w net.ipv4.ip_forward=1", "iptables -t nat -A POSTROUTING -s 10.10.0.0/24 ! -o br0 -j MASQUERADE", "ip netns exec pizza-a ping -c2 172.17.0.1"],
      out: ["net.ipv4.ip_forward = 1", "64 bytes from 172.17.0.1: icmp_seq=1 ttl=63 time=0.177 ms", "64 bytes from 172.17.0.1: icmp_seq=2 ttl=63 time=0.082 ms"],
      body: `<p>Two things turn the container into a router: <code>ip_forward=1</code> lets it pass packets between interfaces, and a
        <dfn data-g="nat">MASQUERADE</dfn> rule rewrites the private source 10.10.0.x into its own address on the way out.</p>
        <p>The outside never sees 10.10.0.10. The reply comes back to 172.17.0.2, and the kernel's connection tracking puts 10.10.0.10 back. <b>ttl=63</b>:
        one router hop.</p>`,
      real: [
        { kind: "TCPDUMP", title: "On the container's eth0, pizza-a's ping wears the container's address", cmd: "tcpdump -ni eth0 -c 4 icmp   # while pizza-a pings 172.17.0.1",
          out: "11:56:36.221851 IP 172.17.0.2 > 172.17.0.1: ICMP echo request, id 171, seq 1, length 64\n11:56:36.221899 IP 172.17.0.1 > 172.17.0.2: ICMP echo reply, id 171, seq 1, length 64",
          rows: [["172.17.0.2 > 172.17.0.1", "Sent by pizza-a (10.10.0.10), rewritten by MASQUERADE."]] },
        { kind: "CONNTRACK", title: "The kernel remembers the swap", cmd: "conntrack -L -p icmp",
          out: "icmp     1 28 src=10.10.0.10 dst=172.17.0.1 type=8 code=0 id=171 src=172.17.0.1 dst=172.17.0.2 type=0 code=0 id=171 mark=0 use=1",
          rows: [["src=10.10.0.10 dst=172.17.0.1", "The original packet, as pizza-a sent it."], ["src=172.17.0.1 dst=172.17.0.2", "The reply it expects: to the container's own address."]] },
      ],
      why: `<b>Why the guide's own check uses example.com:</b> on your machine, <code>ip netns exec pizza-a curl -sI https://example.com</code> reaches the
        internet through this NAT. This capture was made where the internet isn't reachable, so it pings the container's gateway instead: same NAT, same proof.`,
      remember: "NAT lets private addresses out by borrowing the machine's own address, and conntrack remembers who to give the answer to.",
    },
    {
      title: "Now map it to Kubernetes",
      lead: "You just built a Pod network. Here's who does each job in your cluster.",
      focus: [0, 0, 1200, 760],
      hl: [],
      body: `<table style="width:100%;border-collapse:collapse;font-size:15px">
        <tr><td style="padding:4px 6px"><b>Namespace</b></td><td>a Pod (all its containers share it)</td></tr>
        <tr><td style="padding:4px 6px"><b>veth pair</b></td><td>the Pod's <code>eth0</code> ↔ the node's <code>lxc…</code> (Lessons 1 and 5)</td></tr>
        <tr><td style="padding:4px 6px"><b>Bridge</b></td><td>Cilium doesn't use one: an eBPF program on each lxc cable does the switching and routing</td></tr>
        <tr><td style="padding:4px 6px"><b>Gateway</b></td><td><code>cilium_host</code> on every node</td></tr>
        <tr><td style="padding:4px 6px"><b>NAT</b></td><td>Pods' traffic to outside the cluster is masqueraded to the node's IP</td></tr></table>
        <p>Every lesson after this one is these four ideas, automated and scaled to thousands of Pods.</p>`,
      go: { href: "?lesson=pod-network", text: "Lesson 5: how Kubernetes builds this for every Pod" },
    },
  ],
  end: {
    title: "You built a Pod network from scratch",
    html: `<ol>
      <li><b>A network namespace</b> is an empty, private network stack: an apartment.</li>
      <li><b>A veth pair</b> is a cable between two namespaces.</li>
      <li><b>Ports belong to a namespace</b>, so every Pod can use port 80.</li>
      <li><b>A bridge</b> connects many cables; with an address it's also the gateway.</li>
      <li><b>NAT</b> (MASQUERADE) lets private addresses reach the outside, and conntrack brings answers back.</li></ol>
      <p>Hands on: <a href="/01-linux-networking/">Module 01</a>, then <a href="/02-pod-networking/">Module 02</a> to find each piece inside a real Pod.</p>`,
    cmd: ["docker rm -f netlab   # throw the whole lab away"],
  },
});
